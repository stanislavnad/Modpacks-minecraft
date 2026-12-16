/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { clearAuthToken, setAuthToken } from '../utils/authStorage';
import { useFetch } from './useFetch';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const { loading, error, setError, get, post } = useFetch(null, {
    immediate: false,
  });

  useEffect(() => {
    let active = true;

    get('/api/auth/me', { updateData: false, silent: true })
      .then((response) => {
        if (active) {
          setUser(response?.user || null);
        }
      })
      .catch(() => {
        clearAuthToken();
        if (active) {
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setInitializing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [get]);

  const login = useCallback(
    async ({ email, password, rememberMe = true }) => {
      const response = await post('/api/auth/login', {
        email,
        password,
        rememberMe,
      });
      setAuthToken(response.token, rememberMe);
      setUser(response.user);
      return response.user;
    },
    [post],
  );

  const register = useCallback(
    async ({ username, email, password }) => {
      const response = await post('/api/auth/register', {
        username,
        email,
        password,
      });
      setAuthToken(response.token, true);
      setUser(response.user);
      return response.user;
    },
    [post],
  );

  const logout = useCallback(async () => {
    try {
      await post('/api/auth/logout', {});
    } finally {
      clearAuthToken();
      setUser(null);
    }
  }, [post]);

  const clearError = useCallback(() => {
    setError(null);
  }, [setError]);

  const value = {
    user,
    isAuthenticated: Boolean(user),
    initializing,
    loading,
    error,
    clearError,
    login,
    register,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Користувацький хук для авторизації користувача
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth має використовуватися всередині AuthProvider');
  }
  return context;
}

export default useAuth;
