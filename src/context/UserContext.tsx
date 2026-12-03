import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { brazeSyncProfile } from '../utils/braze';
import { getPersistedIdentity, IDENTITY_CHANGED_EVENT } from '../utils/userId';

interface UserProfile {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  dni: string;
}

interface UserContextType {
  user: UserProfile;
  updateUser: (newData: Partial<UserProfile>) => void;
  getInitials: () => string;
  getFullName: () => string;
}

const UserContext = createContext<UserContextType | undefined>(undefined);

/** Perfil de ejemplo para quien aún no se registró en este navegador. */
const DEFAULT_PROFILE: UserProfile = {
  firstName: 'María',
  lastName: 'Rodríguez',
  email: 'maria.rodriguez@email.com',
  phone: '+57 300 456 7890',
  dni: '12.345.678',
};

// ─── Perfil persistido por usuario (solo en este navegador) ─────────────────
// Se guarda por user_id para que, al recargar o al volver desde un push o un
// deep link, la app muestre los datos del usuario identificado y no el perfil
// de ejemplo. El documento (dni) no se persiste.
const PROFILE_STORAGE_PREFIX = 'minders_user_profile_';

function loadStoredProfile(userId: string | null): UserProfile | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${PROFILE_STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<UserProfile>;
    return { ...DEFAULT_PROFILE, dni: DEFAULT_PROFILE.dni, ...stored };
  } catch {
    return null;
  }
}

function storeProfile(userId: string | null, profile: UserProfile): void {
  if (!userId) return;
  try {
    const { firstName, lastName, email, phone } = profile;
    localStorage.setItem(
      `${PROFILE_STORAGE_PREFIX}${userId}`,
      JSON.stringify({ firstName, lastName, email, phone })
    );
  } catch {
    // Sin acción.
  }
}

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile>(
    () => loadStoredProfile(getPersistedIdentity().userId) ?? DEFAULT_PROFILE
  );

  // Cambio de identidad (login o registro por celular): carga el perfil
  // guardado de ese usuario, si existe. No se reenvía a Braze (no es un cambio).
  useEffect(() => {
    const onIdentityChanged = (event: Event) => {
      const userId = (event as CustomEvent<{ userId?: string }>).detail?.userId ?? null;
      const stored = loadStoredProfile(userId);
      if (stored) setUser(stored);
    };
    window.addEventListener(IDENTITY_CHANGED_EVENT, onIdentityChanged);
    return () => window.removeEventListener(IDENTITY_CHANGED_EVENT, onIdentityChanged);
  }, []);

  const updateUser = (newData: Partial<UserProfile>) => {
    setUser((prev) => {
      const next = { ...prev, ...newData };
      storeProfile(getPersistedIdentity().userId, next);
      return next;
    });

    // Todo cambio de perfil (registro o edición en Perfil) se refleja en el
    // perfil de Braze: nombre, apellido, email y celular. El documento (dni)
    // nunca se envía. Amplitude no recibe estos datos.
    brazeSyncProfile({
      firstName: newData.firstName,
      lastName: newData.lastName,
      email: newData.email,
      phone: newData.phone,
    });
  };

  const getInitials = () => {
    const first = user.firstName.charAt(0).toUpperCase();
    const last = user.lastName.charAt(0).toUpperCase();
    return `${first}${last}`;
  };

  const getFullName = () => {
    return `${user.firstName} ${user.lastName}`;
  };

  return (
    <UserContext.Provider value={{ user, updateUser, getInitials, getFullName }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
}
