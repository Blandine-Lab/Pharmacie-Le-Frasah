// src/context/AuthContext.jsx — VERSION DOUBLE LOGIN e-PHARMA — CORRIGÉ FINAL v2
import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../services/api';

const AuthContext = createContext();
export const useAuth = () => useContext(AuthContext);

// ✅ Clés de session (anti-boucle /auth/me sur remount)
const SESSION_VERIFIED_KEY = 'epharma_verified';
const SESSION_PORTAL_KEY = 'epharma_portal_ok';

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
    firstSegment === 'login' ||
    firstSegment === 'portal';
  const slug = isGlobalPath ? null : firstSegment;

  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  });
  const [tenant, setTenant] = useState(() => {
    try {
      return JSON.parse(
        localStorage.getItem('tenant') ||
          localStorage.getItem('pharmacie') ||
          'null'
      );
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [tenantLoading, setTenantLoading] = useState(false);
  const [token, setToken] = useState(localStorage.getItem('token'));

  const verifyingRef = useRef(false);
  const hasVerifiedRef = useRef(false);

  // ============================================================
  // LOGOUT — sans boucle
  // ============================================================
  const logout = useCallback(
    (redirect = true) => {
      [
        'token',
        'access_token',
        'tenant',
        'pharmacie',
        'tenant_id',
        'tenant_slug',
        'pharmacy_slug',
        'selected_pharmacy',
        'selected_pharmacy_slug',
        'user',
        'refreshToken',
      ].forEach((k) => localStorage.removeItem(k));

      sessionStorage.removeItem(SESSION_PORTAL_KEY);
      sessionStorage.removeItem(SESSION_VERIFIED_KEY); // ✅ réinitialise le guard session

      setToken(null);
      setUser(null);
      setTenant(null);
      hasVerifiedRef.current = false;
      verifyingRef.current = false;

      // Retour au Portail (Login 1), pas vers /login
      // ✅ On ne navigate pas si on est déjà sur / ou /login, sinon boucle
      if (
        redirect &&
        window.location.pathname !== '/' &&
        window.location.pathname !== '/login'
      ) {
        navigate('/', { replace: true });
      }
    },
    [navigate]
  );

  // ============================================================
  // 1) Vérifier le token au démarrage — UNE SEULE FOIS PAR SESSION
  // ============================================================
  const verifyToken = useCallback(async () => {
    // ✅ Anti-boucle intra-mount
    if (verifyingRef.current || hasVerifiedRef.current) return;

    const storedToken =
      localStorage.getItem('token') || localStorage.getItem('access_token');

    // ✅ 1) Pas de token → rien à vérifier, on s'arrête NET (aucun appel /auth/me)
    //    C'est le cas NORMAL sur Portail / Login.
    if (!storedToken) {
      setLoading(false);
      return;
    }

    // ✅ 2) Déjà vérifié dans cette session → on saute l'appel
    //    (protège aussi contre les remounts du provider)
    if (sessionStorage.getItem(SESSION_VERIFIED_KEY) === 'ok') {
      hasVerifiedRef.current = true;
      setLoading(false);
      return;
    }

    verifyingRef.current = true;

    try {
      const { data } = await api.get('/auth/me');
      // Le backend peut renvoyer { success, user } ou { user } ou { data }
      const payload = data?.data || data;
      const fetchedUser = payload?.user || payload;

      if (fetchedUser?.id || fetchedUser?.email) {
        setUser(fetchedUser);
        localStorage.setItem('user', JSON.stringify(fetchedUser));

        const t =
          fetchedUser?.tenant ||
          fetchedUser?.pharmacie ||
          fetchedUser?.pharmacy ||
          payload?.tenant ||
          null;

        if (t) {
          setTenant(t);
          localStorage.setItem('tenant', JSON.stringify(t));
          localStorage.setItem('pharmacie', JSON.stringify(t));
          if (t.id) localStorage.setItem('tenant_id', t.id);
          if (t.slug) {
            localStorage.setItem('tenant_slug', t.slug);
            localStorage.setItem('pharmacy_slug', t.slug);
          }
        } else if (fetchedUser?.tenant_id) {
          localStorage.setItem('tenant_id', fetchedUser.tenant_id);
          if (fetchedUser?.tenant_slug) {
            localStorage.setItem('tenant_slug', fetchedUser.tenant_slug);
            localStorage.setItem('pharmacy_slug', fetchedUser.tenant_slug);
          }
        }

        hasVerifiedRef.current = true;
        sessionStorage.setItem(SESSION_VERIFIED_KEY, 'ok'); // ✅
      } else {
        // Réponse inattendue : on nettoie en silence, pas de logout en boucle
        localStorage.removeItem('token');
        localStorage.removeItem('access_token');
        setToken(null);
        setUser(null);
      }
    } catch (err) {
      // ✅ FIX : on ne fait PAS logout() ici, sinon boucle navigate -> verify -> logout
      if (err?.response?.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('access_token');
        localStorage.removeItem('user');
        setToken(null);
        setUser(null);
        sessionStorage.removeItem(SESSION_VERIFIED_KEY);
      } else {
        // Erreur réseau : on garde la session en cache, on ne déconnecte pas
        console.warn(
          '[auth/me] erreur réseau, on garde la session en cache',
          err?.message
        );
      }
    } finally {
      setLoading(false);
      verifyingRef.current = false;
    }
  }, []);

  useEffect(() => {
    verifyToken();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // ✅ Une seule fois au démarrage

  // ============================================================
  // 2) Charger le tenant courant depuis le slug de l'URL
  // ============================================================
  useEffect(() => {
    if (!slug) {
      // Sur Portail / Login, on garde le tenant choisi par logo si il existe
      // On ne met pas tenant à null pour ne pas casser l'affichage du logo
      return;
    }
    let cancelled = false;
    setTenantLoading(true);
    api
      .get(`/tenants/by-slug/${slug}`)
      .then(({ data }) => {
        if (cancelled) return;
        const t = data?.tenant || data?.data || data;
        if (t?.id) {
          setTenant(t);
          localStorage.setItem('tenant', JSON.stringify(t));
          localStorage.setItem('pharmacie', JSON.stringify(t)); // compat HomePharma
          localStorage.setItem('tenant_id', t.id);
          localStorage.setItem('tenant_slug', t.slug);
          localStorage.setItem('pharmacy_slug', t.slug);
          localStorage.setItem('selected_pharmacy', JSON.stringify(t));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn(
          '[tenant by slug] échec :',
          err?.response?.status,
          err?.message
        );
      })
      .finally(() => {
        if (!cancelled) setTenantLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // ============================================================
  // 3) Rafraîchir le tenant si l'onglet reprend le focus — avec debounce
  // ============================================================
  useEffect(() => {
    if (!slug || !token) return;
    let timeout;
    const handleFocus = () => {
      clearTimeout(timeout);
      timeout = setTimeout(async () => {
        try {
          const { data } = await api.get(`/tenants/by-slug/${slug}`);
          const t = data?.tenant || data?.data || data;
          if (t?.id) {
            setTenant(t);
            localStorage.setItem('tenant', JSON.stringify(t));
            localStorage.setItem('pharmacie', JSON.stringify(t));
          }
        } catch {
          /* silencieux */
        }
      }, 1000);
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      clearTimeout(timeout);
    };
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
      // ✅ On envoie le slug choisi par logo si on est sur le Portail
      const chosenSlug =
        localStorage.getItem('pharmacy_slug') ||
        localStorage.getItem('tenant_slug') ||
        slug ||
        null;

      const payload = { email, password };
      if (chosenSlug) payload.tenant_slug = chosenSlug;

      const { data } = await api.post('/auth/login', payload);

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

      const currentPharma =
        pharmacie ||
        tenantFromApi ||
        newUser?.pharmacie ||
        newUser?.pharmacy ||
        newUser?.tenant ||
        null;

      // --- Persistance localStorage
      localStorage.setItem('token', newToken);
      localStorage.setItem('user', JSON.stringify(newUser));
      if (refreshToken) localStorage.setItem('refreshToken', refreshToken);

      if (currentPharma) {
        localStorage.setItem('tenant', JSON.stringify(currentPharma));
        localStorage.setItem('pharmacie', JSON.stringify(currentPharma)); // compat HomePharma
        localStorage.setItem(
          'selected_pharmacy',
          JSON.stringify(currentPharma)
        );
        if (currentPharma.id)
          localStorage.setItem('tenant_id', currentPharma.id);
        if (currentPharma.slug) {
          localStorage.setItem('tenant_slug', currentPharma.slug);
          localStorage.setItem('pharmacy_slug', currentPharma.slug);
        }
      } else if (newUser?.tenant_id) {
        localStorage.setItem('tenant_id', newUser.tenant_id);
      }

      // Fallbacks user.tenant_slug / user.slug
      const userSlugRaw =
        newUser?.tenant_slug ||
        newUser?.slug ||
        newUser?.tenant?.slug ||
        null;
      if (userSlugRaw) {
        localStorage.setItem('tenant_slug', userSlugRaw);
        localStorage.setItem('pharmacy_slug', userSlugRaw);
      }

      // --- State React
      setToken(newToken);
      setUser(newUser);
      if (currentPharma) setTenant(currentPharma);

      hasVerifiedRef.current = true; // ✅ déjà vérifié via le login
      sessionStorage.setItem(SESSION_VERIFIED_KEY, 'ok'); // ✅

      // --- Slug déduit (ordre de priorité)
      const userSlug =
        currentPharma?.slug ||
        userSlugRaw ||
        chosenSlug ||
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
    isAuthenticated: !!user && !!token,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};