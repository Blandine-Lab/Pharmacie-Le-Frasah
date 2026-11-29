// src/context/AuthContext.jsx — VERSION DOUBLE LOGIN e-PHARMA (CORRIGÉE)
import { createContext, useContext, useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../services/api';

const AuthContext = createContext();
export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();

  // Extrait le slug de l'URL (/frasah/dashboard -> frasah)
  // '/' (Portail) et '/login' (Login 2) et '/super-admin' => slug = null
  const pathSegments = location.pathname.split('/').filter(Boolean);
  const firstSegment = pathSegments[0];
  const isGlobalPath =
    !firstSegment ||
    firstSegment === 'super-admin' ||
    firstSegment === 'login';
  const slug = isGlobalPath ? null : firstSegment;

  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tenantLoading, setTenantLoading] = useState(false);
  const [token, setToken] = useState(localStorage.getItem('token'));

  // 1) Vérifier le token au démarrage
  useEffect(() => {
    if (token) verifyToken();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const verifyToken = async () => {
    try {
      const { data } = await api.get('/auth/me');
      if (data.success) {
        setUser(data.user);
        if (data.user?.tenant_id) {
          localStorage.setItem('tenant_id', data.user.tenant_id);
        }
      } else {
        logout();
      }
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  };

  // 2) Charger le tenant courant depuis le slug de l'URL
  useEffect(() => {
    if (!slug || !token) {
      setTenant(null);
      return;
    }
    let cancelled = false;
    setTenantLoading(true);
    api
      .get(`/tenants/by-slug/${slug}`)
      .then(({ data }) => {
        if (cancelled) return;
        const t = data?.tenant || data;
        setTenant(t);
        localStorage.setItem('tenant', JSON.stringify(t));
        localStorage.setItem('pharmacie', JSON.stringify(t)); // compat HomePharma
        if (t?.id) localStorage.setItem('tenant_id', t.id);
        if (t?.slug) localStorage.setItem('tenant_slug', t.slug);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(
          '[tenant by slug] échec :',
          err?.response?.status,
          err?.message
        );
        setTenant(null);
      })
      .finally(() => {
        if (!cancelled) setTenantLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, token]);

  // 3) Rafraîchir le tenant si l'onglet reprend le focus
  useEffect(() => {
    if (!slug || !token) return;
    const handleFocus = async () => {
      try {
        const { data } = await api.get(`/tenants/by-slug/${slug}`);
        const t = data?.tenant || data;
        if (t) {
          setTenant(t);
          localStorage.setItem('tenant', JSON.stringify(t));
          localStorage.setItem('pharmacie', JSON.stringify(t));
        }
      } catch (e) {
        /* silencieux */
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [slug, token]);

  // ============================================================
  // LOGIN — signature (email, password)
  // Un SEUL appel API. Retourne { success, user, pharmacie, slug }
  // ============================================================
  const login = async (email, password) => {
    if (!api || typeof api.post !== 'function') {
      return { success: false, error: 'Configuration API incorrecte' };
    }
    try {
      const { data } = await api.post('/auth/login', { email, password });

      if (!data?.success || !data?.token) {
        return { success: false, error: data?.error || 'Réponse inattendue' };
      }

      const {
        token: newToken,
        user: newUser,
        pharmacie,
        tenant: tenantFromApi,
        refreshToken,
      } = data;

      const currentPharma = pharmacie || tenantFromApi || newUser?.tenant;

      // --- Persistance localStorage
      localStorage.setItem('token', newToken);
      localStorage.setItem('user', JSON.stringify(newUser));
      if (refreshToken) localStorage.setItem('refreshToken', refreshToken);

      if (currentPharma) {
        localStorage.setItem('tenant', JSON.stringify(currentPharma));
        localStorage.setItem('pharmacie', JSON.stringify(currentPharma)); // compat HomePharma
        if (currentPharma.id) localStorage.setItem('tenant_id', currentPharma.id);
        if (currentPharma.slug)
          localStorage.setItem('tenant_slug', currentPharma.slug);
      } else if (newUser?.tenant_id) {
        localStorage.setItem('tenant_id', newUser.tenant_id);
      }
      if (newUser?.tenant_slug)
        localStorage.setItem('tenant_slug', newUser.tenant_slug);

      // --- State React
      setToken(newToken);
      setUser(newUser);
      if (currentPharma) setTenant(currentPharma);

      // --- Slug déduit (ordre de priorité)
      const userSlug =
        currentPharma?.slug ||
        newUser?.tenant_slug ||
        newUser?.slug ||
        newUser?.tenant?.slug ||
        null;

      return {
        success: true,
        user: newUser,
        pharmacie: currentPharma,
        slug: userSlug,
      };
    } catch (error) {
      const message =
        error.response?.data?.error || error.message || 'Erreur inconnue';
      console.error('[login] échec :', message, error);
      return { success: false, error: message };
    }
  };

  // ============================================================
  // LOGOUT — vide tout, y compris le marqueur du Portail
  // ============================================================
  const logout = () => {
    ['token', 'tenant', 'pharmacie', 'tenant_id', 'tenant_slug', 'user', 'refreshToken'].forEach(
      (k) => localStorage.removeItem(k)
    );
    // Double login : on efface la preuve qu'on a passé le Portail
    sessionStorage.removeItem('epharma_portal_ok');
    setToken(null);
    setUser(null);
    setTenant(null);
    // Retour au Portail (Login 1), pas vers /login
    navigate('/', { replace: true });
  };

  const switchTenant = (newTenant) => {
    if (!newTenant?.slug) return;
    navigate(`/${newTenant.slug}/dashboard`);
  };

  const hasPermission = (requiredRole) => {
    if (!user) return false;
    if (user.role === 'super_admin' || user.role === 'admin') return true;
    if (requiredRole === 'admin') return false;
    if (Array.isArray(user.permissions) && user.permissions.length)
      return user.permissions.includes(requiredRole);
    const rolePermissions = {
      manager: [
        'dashboard',
        'stocks',
        'entrees',
        'sorties',
        'rapports',
        'clients',
        'vendeurs',
        'caisse',
        'parametres',
        'sauvegarde',
        'fournisseurs',
        'mouvements',
        'alertes-stock',
        'alertes-peremption',
        'ordonnances',
        'commandes',
        'inventaire',
        'ajustements',
        'retours',
        'etiquettes',
      ],
      user: ['dashboard', 'stocks', 'sorties', 'rapports'],
    };
    return (rolePermissions[user.role] || []).includes(requiredRole);
  };

  const value = {
    user,
    tenant,
    hopital: tenant, // compatibilité Home e-santé
    pharmacie: tenant, // 🔑 HomePharma : pharmacie || hopital
    setTenant,
    switchTenant,
    isSuperAdmin: user?.role === 'super_admin' || user?.is_super_admin === true,
    isAdmin: ['admin', 'super_admin'].includes(user?.role),
    tenantId: tenant?.id || user?.tenant_id || null,
    tenantSlug: tenant?.slug || slug || null,
    loading: loading || tenantLoading,
    login,
    logout,
    hasPermission,
    isAuthenticated: !!user,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};