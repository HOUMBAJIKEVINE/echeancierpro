import { useEffect, useState } from 'react';

/**
 * Valeur débouncée : retard la propagation d'un champ de recherche
 * (anti-rebond) pour ne pas requêter le serveur à chaque frappe.
 *
 * @param value - valeur saisie par l'utilisateur
 * @param delay - délai d'attente en ms (défaut : 350)
 * @returns la valeur stabilisée après le délai
 */
export function useDebouncedValue<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

export default useDebouncedValue;
