import { useQuery } from '@tanstack/react-query';
import { listCharacters } from '@/services/characters/api';

export function useCharacters(enabled = true) {
  return useQuery({
    queryKey: ['characters'],
    queryFn: listCharacters,
    enabled,
    retry: false,
  });
}
