import React, { useState, useEffect, useCallback } from 'react';
import LandingPage from './pages/LandingPage';
import Dashboard from './pages/Dashboard';
import Profile from './pages/Profile';
import Models from './pages/Models';
import History from './pages/History';
import Devices from './pages/Devices';
import AdminConsole from './pages/AdminConsole';
import RegisteredUsers from './pages/RegisteredUsers';
import UserRegisteredDevices from './pages/UserRegisteredDevices';
import AuthModal from './components/AuthModal';
import { getCurrentUser, googleAuth } from './services/api';

const VALID_PAGES = ['landing', 'profile', 'dashboard', 'models', 'history', 'devices', 'admin', 'registered-users', 'user-devices'];
const PROTECTED_PAGES = ['profile', 'dashboard', 'models', 'history', 'devices', 'admin', 'registered-users', 'user-devices'];

const getPageFromUrl = () => {
  // If an old hash exists (e.g. #dashboard), strip it
  if (window.location.hash) {
    const hash = window.location.hash.replace('#', '').toLowerCase();
    if (VALID_PAGES.includes(hash)) return hash;
  }
  const pathname = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (VALID_PAGES.includes(pathname)) {
    return pathname;
  }
  if (!pathname || pathname === '') {
    return 'landing';
  }
  return null;
};

const getUrlForPage = (page) => {
  if (page === 'landing') return '/';
  return `/${page}`;
};

function App() {
  // 1. Persistent Auth State (Retained across reloads and browser restarts - NO auto-logout)
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const token = localStorage.getItem('wt_token');
      const stored = localStorage.getItem('wt_user');
      if (token && stored) {
        return JSON.parse(stored);
      }
      return null;
    } catch {
      return null;
    }
  });

  // 2. Page Navigation State (Clean Path URLs without '#')
  const [currentPage, setCurrentPage] = useState(() => {
    const token = localStorage.getItem('wt_token');
    const stored = localStorage.getItem('wt_user');
    const isAuthenticated = Boolean(token && stored);

    // If user is NOT logged in, always show landing page first
    if (!isAuthenticated) {
      return 'landing';
    }

    // If user is authenticated, check clean URL pathname
    const pageFromUrl = getPageFromUrl();
    let userRole = 'USER';
    let userAllowedTabs = [];
    try {
      if (stored) {
        const parsed = JSON.parse(stored);
        userRole = String(parsed.role || 'USER').toLowerCase();
        userAllowedTabs = Array.isArray(parsed.allowedTabs) ? parsed.allowedTabs : [];
      }
    } catch {}

    const ADMIN_PAGES = ['admin', 'registered-users', 'user-devices', 'models'];

    const resolvePage = (candidate) => {
      if (!candidate || !VALID_PAGES.includes(candidate) || candidate === 'landing') {
        candidate = 'dashboard';
      }
      if (userRole === 'admin') {
        if (candidate === 'profile') return 'dashboard';
        return candidate;
      }
      if (userRole === 'operator') {
        const allowed = userAllowedTabs.length > 0 ? userAllowedTabs : ['dashboard', 'devices', 'history'];
        if (allowed.includes(candidate)) return candidate;
        return allowed[0] || 'dashboard';
      }
      // Standard user
      if (ADMIN_PAGES.includes(candidate)) {
        return 'dashboard';
      }
      return candidate;
    };

    if (pageFromUrl && VALID_PAGES.includes(pageFromUrl)) {
      return resolvePage(pageFromUrl);
    }
    const saved = localStorage.getItem('wt_current_page');
    return resolvePage(saved);
  });

  // Sync latest user details including allowedTabs from server on mount
  useEffect(() => {
    const token = localStorage.getItem('wt_token');
    if (token) {
      getCurrentUser()
        .then((res) => {
          if (res.data?.success && res.data.user) {
            setCurrentUser(res.data.user);
            localStorage.setItem('wt_user', JSON.stringify(res.data.user));
          }
        })
        .catch(() => {});
    }

    // Handle Google OAuth redirect response if access_token is present in URL hash
    if (typeof window !== 'undefined' && window.location.hash && window.location.hash.includes('access_token=')) {
      const hash = window.location.hash.substring(1);
      const params = new URLSearchParams(hash);
      const accessToken = params.get('access_token');
      if (accessToken) {
        // If this window was opened as a popup by AuthModal, notify the opener window and close
        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage(
              { type: 'GOOGLE_AUTH_TOKEN', accessToken },
              '*'
            );
            window.close();
            return;
          } catch (e) {
            console.warn('[Google OAuth popup postMessage error]', e);
          }
        }

        fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${accessToken}` },
        })
          .then((res) => res.json())
          .then((profile) => {
            if (profile?.email) {
              return googleAuth({
                email: profile.email,
                name: profile.name,
                picture: profile.picture,
                sub: profile.sub,
                token: accessToken,
              });
            }
          })
          .then((authRes) => {
            if (authRes?.data?.success) {
              const { token: jwtToken, user } = authRes.data;
              localStorage.setItem('wt_token', jwtToken);
              localStorage.setItem('wt_user', JSON.stringify(user));
              setCurrentUser(user);
              window.history.replaceState({ page: 'dashboard' }, '', '/dashboard');
              setCurrentPage('dashboard');
            }
          })
          .catch((err) => {
            console.warn('[Google OAuth URL hash handling]', err);
          });
      }
    }
  }, []);

  // 3. Popup Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('signin'); // 'signin' or 'signup'

  const handleOpenAuth = (mode = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const handleNavigate = useCallback((page) => {
    if (!VALID_PAGES.includes(page)) return;

    // Check authentication for protected pages
    const token = localStorage.getItem('wt_token');
    const stored = localStorage.getItem('wt_user');
    const isAuthenticated = Boolean(token && stored);

    if (PROTECTED_PAGES.includes(page) && !isAuthenticated) {
      // Prompt sign in modal and remain on landing page
      handleOpenAuth('signin');
      setCurrentPage('landing');
      window.history.pushState(null, '', '/');
      return;
    }

    // Role-based route guard
    const userRole = String(currentUser?.role || '').toLowerCase();
    const ADMIN_PAGES = ['admin', 'registered-users', 'user-devices', 'models'];

    if (userRole === 'admin') {
      if (page === 'profile') {
        setCurrentPage('dashboard');
        return;
      }
    } else if (userRole === 'operator') {
      const allowed = Array.isArray(currentUser?.allowedTabs) && currentUser.allowedTabs.length > 0
        ? currentUser.allowedTabs
        : ['dashboard', 'devices', 'history'];
      if (!allowed.includes(page) && page !== 'landing') {
        const fallback = allowed[0] || 'dashboard';
        setCurrentPage(fallback);
        localStorage.setItem('wt_current_page', fallback);
        window.history.replaceState({ page: fallback }, '', getUrlForPage(fallback));
        return;
      }
    } else {
      // Regular user cannot access admin pages
      if (ADMIN_PAGES.includes(page)) {
        setCurrentPage('dashboard');
        localStorage.setItem('wt_current_page', 'dashboard');
        window.history.replaceState({ page: 'dashboard' }, '', '/dashboard');
        return;
      }
    }

    setCurrentPage(page);
    localStorage.setItem('wt_current_page', page);

    const targetUrl = getUrlForPage(page);
    // Push new clean path without '#' and clear any trailing hash
    if (window.location.pathname !== targetUrl || window.location.hash) {
      window.history.pushState({ page }, '', targetUrl);
    }
    window.scrollTo(0, 0);
  }, []);

  const handleAuthSuccess = (user, token) => {
    setCurrentUser(user);
    handleNavigate('dashboard');
  };

  const handleLogout = () => {
    localStorage.removeItem('wt_token');
    localStorage.removeItem('wt_user');
    localStorage.removeItem('wt_current_page');
    setCurrentUser(null);
    setCurrentPage('landing');
    window.history.pushState(null, '', '/');
  };

  // Sync with browser back/forward buttons and enforce clean path URLs
  useEffect(() => {
    const token = localStorage.getItem('wt_token');
    const stored = localStorage.getItem('wt_user');
    const isAuthenticated = Boolean(token && stored);

    // If an existing hash (#) is in the URL, replace it with clean path immediately
    if (window.location.hash) {
      const pageFromHash = window.location.hash.replace('#', '').toLowerCase();
      const targetPage = VALID_PAGES.includes(pageFromHash) ? pageFromHash : currentPage;
      const cleanPath = getUrlForPage(targetPage);
      window.history.replaceState({ page: targetPage }, '', cleanPath);
    } else {
      const currentPath = getUrlForPage(currentPage);
      if (window.location.pathname !== currentPath) {
        window.history.replaceState({ page: currentPage }, '', currentPath);
      }
    }

    if (!isAuthenticated && currentPage !== 'landing') {
      setCurrentPage('landing');
      window.history.replaceState(null, '', '/');
    }

    const handlePopState = () => {
      const page = getPageFromUrl() || 'landing';
      const currentToken = localStorage.getItem('wt_token');
      const currentStored = localStorage.getItem('wt_user');
      const isAuth = Boolean(currentToken && currentStored);

      if (PROTECTED_PAGES.includes(page) && !isAuth) {
        handleOpenAuth('signin');
        setCurrentPage('landing');
        window.history.replaceState(null, '', '/');
      } else {
        const ADMIN_PAGES = ['admin', 'registered-users', 'user-devices'];
        let isUserAdmin = false;
        try {
          if (currentUser) {
            isUserAdmin = String(currentUser.role).toUpperCase() === 'ADMIN';
          } else if (currentStored) {
            const parsed = JSON.parse(currentStored);
            isUserAdmin = String(parsed.role || '').toUpperCase() === 'ADMIN';
          }
        } catch {}

        if (ADMIN_PAGES.includes(page) && !isUserAdmin) {
          setCurrentPage('dashboard');
          localStorage.setItem('wt_current_page', 'dashboard');
          window.history.replaceState(null, '', '/dashboard');
        } else {
          setCurrentPage(page);
          localStorage.setItem('wt_current_page', page);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentPage]);

  return (
    <>
      {/* 1. Landing Page (Shown First) */}
      {currentPage === 'landing' && (
        <LandingPage
          onNavigate={handleNavigate}
          onOpenAuth={handleOpenAuth}
          currentUser={currentUser}
          onLogout={handleLogout}
        />
      )}

      {/* 2. User Profile Tab (Normal Page View) */}
      {currentPage === 'profile' && (
        <Profile
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
          onProfileUpdated={(updated) => setCurrentUser(updated)}
        />
      )}

      {/* 3. Main Dashboard (Shown after Login) */}
      {currentPage === 'dashboard' && (
        <Dashboard
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* 4. Motor Models Category Specifications */}
      {currentPage === 'models' && (
        <Models
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* 5. Devices Management */}
      {currentPage === 'devices' && (
        <Devices
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* 6. History Logs */}
      {currentPage === 'history' && (
        <History
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* 7. Admin Console (Admin Credentials Only) */}
      {currentPage === 'admin' && (
        <AdminConsole
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
          currentPage="admin"
        />
      )}

      {/* 8. Registered Users (Separate dedicated page) */}
      {currentPage === 'registered-users' && (
        <RegisteredUsers
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* 9. User Registered Devices (Separate dedicated page) */}
      {currentPage === 'user-devices' && (
        <UserRegisteredDevices
          onNavigate={handleNavigate}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
        />
      )}

      {/* Global Sign Up / Sign In Popup Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        initialMode={authModalMode}
        onClose={() => setIsAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </>
  );
}

export default App;
