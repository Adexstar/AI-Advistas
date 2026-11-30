import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageBackButton } from "@/components/navigation/PageBackButton";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Star, CreditCard, CheckCircle, Loader2 } from "lucide-react";
import { usePlan } from "@/hooks/usePlan";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { readCheckoutError } from "@/services/billing/checkoutError";
import { ALLOWANCES } from "@/services/billing/lockedPlan";
import { PLAN_CARDS } from "@/services/billing/planCards";

const Billing = () => {
  const { user } = useAuth();
  const { currentPlan, loading, creditBalance, refresh } = usePlan();
  const [searchParams] = useSearchParams();
  const [upgrading, setUpgrading] = useState<string | null>(null);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);
  const returnedFromCheckout = searchParams.get('checkout') === 'return';

  useEffect(() => {
    if (returnedFromCheckout) void refresh();
    // refresh is a new function each render; this should run once per return visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnedFromCheckout]);
  
  const subscriptionPlans = PLAN_CARDS.map((plan) => ({
    ...plan,
    current: plan.planKey === currentPlan,
  }));
  const allowance = creditBalance?.monthlyAllowance ?? ALLOWANCES[currentPlan].month;
  const spent = creditBalance?.spentMonth ?? 0;
  const dailyCap = creditBalance?.dailyCap ?? ALLOWANCES[currentPlan].day;

  const handleUpgrade = async (planKey: string) => {
    if (!user || planKey === currentPlan || planKey === "free") return;

    setUpgrading(planKey);
    
    try {
      const { data, error } = await supabase.functions.invoke('create-checkout', {
        body: {
          plan: planKey,
          email: user.email,
          name: user.user_metadata?.full_name || user.email?.split('@')[0],
          returnOrigin: window.location.origin,
        }
      });

      if (data?.unavailable || (error && data?.error)) {
        const failure = data?.unavailable || data?.error
          ? { message: data.error || 'Payments are unavailable until Flutterwave is configured.', unavailable: Boolean(data.unavailable) }
          : await readCheckoutError(error);
        if (failure.unavailable) setPaymentsUnavailable(true);
        toast.error(failure.message);
        return;
      }
      if (error || !data?.checkout_url) {
        const failure = error ? await readCheckoutError(error) : { message: 'Checkout did not return a payment link.', unavailable: false };
        if (failure.unavailable) setPaymentsUnavailable(true);
        toast.error(failure.message);
        return;
      }

      window.location.assign(data.checkout_url);
      
    } catch (error) {
      console.error('Error creating checkout:', error);
      const failure = await readCheckoutError(error);
      if (failure.unavailable) setPaymentsUnavailable(true);
      toast.error(failure.message);
    } finally {
      setUpgrading(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="page-container space-y-8 py-4 md:py-6">
      <div className="flex min-w-0 items-start gap-3">
        <PageBackButton fallback="/dashboard" label="Back" />
        <div className="min-w-0">
        <h1 className="text-3xl font-bold">Billing & Plan Controls</h1>
        <p className="text-muted-foreground mt-2">
          Keep credits, limits, and plan access aligned with how your team creates, launches, and operates campaigns.
        </p>
        {returnedFromCheckout && (
          <p className="mt-3 text-sm text-foreground">Payment received by the browser. The plan updates only after Flutterwave verifies the transaction.</p>
        )}
        {paymentsUnavailable && (
          <p className="mt-3 text-sm text-destructive">Paid plans are unavailable until Flutterwave is configured and a test payment is verified.</p>
        )}
        </div>
      </div>

      <Card className="border-border/80 shadow-card">
        <CardHeader className="space-y-3 p-5 sm:p-6">
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="h-5 w-5" />
            Current Plan: {subscriptionPlans.find(p => p.current)?.name || 'Free'}
          </CardTitle>
          <CardDescription>
            Monthly credits and the daily cap for this plan. Ad copy does not use credits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6 p-5 pt-0 sm:p-6 sm:pt-0">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Monthly credits</span>
                <span>
                  {spent.toLocaleString()} / {allowance.toLocaleString()}
                </span>
              </div>
              <Progress
                value={(spent / Math.max(1, allowance)) * 100}
                className="h-2"
              />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Daily cap</span>
                <span>{dailyCap.toLocaleString()} credits</span>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">
                The cap is in credits. A typical image is 1 credit. Video is charged per second.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Subscription Plans */}
      <Card className="border-border/80 shadow-card">
        <CardHeader className="space-y-3 p-5 sm:p-6">
          <CardTitle>Workspace Plans</CardTitle>
          <CardDescription>
            Choose the plan that matches your launch pace, template usage, and campaign operations load.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5 pt-0 sm:p-6 sm:pt-0">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {subscriptionPlans.map((plan, index) => (
              <Card key={index} className={`relative h-full border-border/80 shadow-sm ${plan.popular ? 'ring-2 ring-primary' : ''} ${plan.current ? 'bg-muted/50' : ''}`}>
                {plan.popular && (
                  <Badge className="absolute -top-2 left-1/2 transform -translate-x-1/2 bg-primary">
                    <Star className="mr-1 h-3 w-3" />
                    Most Popular
                  </Badge>
                )}
                {plan.current && (
                  <Badge variant="secondary" className="absolute -top-2 right-4">
                    Current Plan
                  </Badge>
                )}
                <CardHeader className="space-y-3 p-5 sm:p-6">
                  <CardTitle>{plan.name}</CardTitle>
                  <div className="space-y-2">
                    <div className="flex items-baseline">
                      <span className="text-3xl font-bold">${plan.price}</span>
                      <span className="text-muted-foreground ml-1">/month</span>
                    </div>
                    <p className="text-sm leading-6 text-muted-foreground">
                      {plan.description}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {plan.credits.toLocaleString()} monthly credits included
                    </p>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 p-5 pt-0 sm:p-6 sm:pt-0">
                  <ul className="space-y-2">
                    {plan.features.map((feature, featureIndex) => (
                      <li key={featureIndex} className="flex items-start text-sm leading-6">
                        <CheckCircle className="mr-2 h-4 w-4 text-green-500" />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Button 
                    className="w-full" 
                    variant={plan.current ? "secondary" : "default"}
                    disabled={plan.current || plan.planKey === "free" || upgrading === plan.planKey}
                    onClick={() => handleUpgrade(plan.planKey)}
                  >
                    {upgrading === plan.planKey ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Processing...
                      </>
                    ) : plan.current ? (
                      "Current Plan"
                    ) : plan.planKey === "free" ? (
                      "Included"
                    ) : (
                      `Move to ${plan.name}`
                    )}
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Additional Information */}
      <Card>
        <CardHeader>
          <CardTitle>Billing Details</CardTitle>
          <CardDescription>
            Payment and renewal details for the current workspace subscription.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between py-2">
            <span className="text-sm text-muted-foreground">Payment Method</span>
            <span className="text-sm">Flutterwave checkout for cards, bank transfer, and USSD</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-sm text-muted-foreground">Billing Cycle</span>
            <span className="text-sm">Monthly</span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span className="text-sm text-muted-foreground">Next Billing Date</span>
            <span className="text-sm">{currentPlan !== 'free' ? 'TBD after upgrade' : 'N/A'}</span>
          </div>
          <div className="rounded-2xl border border-border/70 bg-secondary/30 p-4 text-sm leading-6 text-muted-foreground">
            Credits reset monthly. Ad copy does not use credits. A typical image is 1 credit, and video is charged per second.
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Billing;