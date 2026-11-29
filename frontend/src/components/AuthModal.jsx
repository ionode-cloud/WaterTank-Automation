import React, { useState, useEffect } from 'react';
import {
  X,
  Lock,
  Mail,
  User as UserIcon,
  Phone,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react';
import { loginUser, registerUser, googleAuth } from '../services/api';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

const isRealClientId = (id) => {
  return (
    id &&
    typeof id === 'string' &&
    id.includes('.apps.googleusercontent.com') &&
    !id.includes('your_google_client_id_here')
  );
};

// Resolves the exact authorized redirect URI matching Google Cloud Console
const getAuthorizedRedirectUri = () => {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (origin.includes('watertank.ionode.cloud')) {
    return 'https://watertank.ionode.cloud/';
  }
  return origin;
};

const AuthModal = ({ isOpen, onClose, initialMode = 'signup', onSuccess }) => {
  const [mode, setMode] = useState(initialMode); // 'signin' or 'signup'
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Listen for authentication message from Google OAuth popup window
  useEffect(() => {
    const handleOAuthMessage = async (event) => {
      if (event.data?.type === 'GOOGLE_AUTH_TOKEN' && event.data.accessToken) {
        const accessToken = event.data.accessToken;
        setGoogleLoading(true);
        try {
          const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (!userInfoRes.ok) {
            throw new Error('Failed to retrieve user profile from Google');
          }
          const profile = await userInfoRes.json();
          if (!profile?.email) {
            throw new Error('Google did not return a valid email address');
          }
          await completeGoogleAuth({
            email: profile.email,
            name: profile.name,
            picture: profile.picture,
            sub: profile.sub,
            token: accessToken,
          });
        } catch (fetchErr) {
          setGoogleLoading(false);
          setErrorMsg(fetchErr.message || 'Failed to retrieve Google profile');
        }
      }
    };

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [mode, onSuccess, onClose]);

  // Form Fields
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
  });

  if (!isOpen) return null;

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
    if (errorMsg) setErrorMsg('');
  };

  const handleSwitchMode = (newMode) => {
    setMode(newMode);
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleUseDemoAdmin = () => {
    setMode('signin');
    setFormData({
      ...formData,
      email: 'admin@hydropulse.io',
      password: 'admin123',
    });
    setErrorMsg('');
  };

  // Execute Backend Google Login & Registration
  const completeGoogleAuth = async ({ email, name, picture, sub, token }) => {
    setErrorMsg('');
    setSuccessMsg('');
    setGoogleLoading(true);

    try {
      const res = await googleAuth({
        email: email.trim().toLowerCase(),
        name: name || email.split('@')[0],
        picture: picture || '',
        sub: sub || `google_${Date.now()}`,
        token: token || '',
      });

      if (res.data?.success) {
        const { token: jwtToken, user } = res.data;
        localStorage.setItem('wt_token', jwtToken);
        localStorage.setItem('wt_user', JSON.stringify(user));
        setSuccessMsg(`Welcome, ${user.name}! ${mode === 'signup' ? 'Registered' : 'Logged in'} via Google.`);
        setTimeout(() => {
          if (onSuccess) onSuccess(user, jwtToken);
          onClose();
        }, 650);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || err.message || 'Google authentication failed');
    } finally {
      setGoogleLoading(false);
    }
  };

  // Direct trigger for official Google OAuth 2.0 native account chooser
  const handleGoogleSignIn = () => {
    setErrorMsg('');
    setSuccessMsg('');

    if (!isRealClientId(GOOGLE_CLIENT_ID)) {
      setErrorMsg('Google OAuth Client ID is missing or invalid in .env file.');
      return;
    }

    setGoogleLoading(true);

    try {
      const redirectUri = getAuthorizedRedirectUri();
      const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
        GOOGLE_CLIENT_ID
      )}&redirect_uri=${encodeURIComponent(
        redirectUri
      )}&response_type=token&scope=email%20profile%20openid&prompt=select_account`;

      const width = 500;
      const height = 620;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;

      const popup = window.open(
        authUrl,
        'google_oauth_popup',
        `width=${width},height=${height},left=${left},top=${top},status=no,menubar=no,toolbar=no`
      );

      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        // Popup was blocked by browser -> fallback to direct redirect in same window
        window.location.href = authUrl;
        return;
      }

      // Check if popup was closed by user without selecting an account
      const timer = setInterval(() => {
        if (popup.closed) {
          clearInterval(timer);
          setGoogleLoading(false);
        }
      }, 700);
    } catch (err) {
      console.error('[Google Sign-In Error]', err);
      setGoogleLoading(false);
      setErrorMsg(err.message || 'Failed to open Google Sign-In');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (mode === 'signup') {
      if (!formData.name.trim()) {
        setErrorMsg('Please enter your full name');
        return;
      }
      if (!formData.email.trim()) {
        setErrorMsg('Please enter a valid email address');
        return;
      }
      if (formData.password.length < 6) {
        setErrorMsg('Password must be at least 6 characters long');
        return;
      }
      if (formData.password !== formData.confirmPassword) {
        setErrorMsg('Passwords do not match');
        return;
      }

      setLoading(true);
      try {
        const res = await registerUser({
          name: formData.name.trim(),
          email: formData.email.trim(),
          password: formData.password,
          phone: formData.phone.trim(),
        });

        if (res.data?.success) {
          const { token, user } = res.data;
          localStorage.setItem('wt_token', token);
          localStorage.setItem('wt_user', JSON.stringify(user));
          setSuccessMsg('Account registered successfully! Redirecting...');
          setTimeout(() => {
            if (onSuccess) onSuccess(user, token);
            onClose();
          }, 700);
        }
      } catch (err) {
        setErrorMsg(err.response?.data?.message || err.message || 'Registration failed');
      } finally {
        setLoading(false);
      }
    } else {
      if (!formData.email.trim()) {
        setErrorMsg('Please enter your email address');
        return;
      }
      if (!formData.password) {
        setErrorMsg('Please enter your password');
        return;
      }

      setLoading(true);
      try {
        const res = await loginUser({
          email: formData.email.trim(),
          password: formData.password,
        });

        if (res.data?.success) {
          const { token, user } = res.data;
          localStorage.setItem('wt_token', token);
          localStorage.setItem('wt_user', JSON.stringify(user));
          setSuccessMsg('Authentication successful! Welcome back.');
          setTimeout(() => {
            if (onSuccess) onSuccess(user, token);
            onClose();
          }, 700);
        }
      } catch (err) {
        setErrorMsg(err.response?.data?.message || err.message || 'Login failed');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="auth-modal-backdrop" onClick={onClose}>
      <div className="auth-modal-card animate-pop-in" onClick={(e) => e.stopPropagation()}>
        {/* Close Button */}
        <button type="button" className="auth-close-btn" onClick={onClose} title="Close">
          <X size={18} />
        </button>

        {/* Modal Header */}
        <div className="auth-modal-header">
          <div className="auth-brand-badge">
            <ShieldCheck size={24} className="auth-shield-icon" />
          </div>
          <h2 className="auth-modal-title">
            {mode === 'signup' ? 'Create Your Account' : 'Sign In to WaterTank'}
          </h2>
          <p className="auth-modal-subtitle">
            {mode === 'signup'
              ? 'Register credentials to access your IoT devices, live telemetry, and control.'
              : 'Enter your credentials to access live telemetry, motor actuation, and history.'}
          </p>
        </div>

        {/* Mode Selector Tabs */}
        <div className="auth-tabs-row">
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('signup')}
          >
            Sign Up
          </button>
          <button
            type="button"
            className={`auth-tab-btn ${mode === 'signin' ? 'active' : ''}`}
            onClick={() => handleSwitchMode('signin')}
          >
            Sign In
          </button>
        </div>

        {/* Google Authentication Button */}
        <div className="auth-social-wrap" style={{ marginTop: '16px' }}>
          <button
            type="button"
            className="btn-google-auth"
            onClick={handleGoogleSignIn}
            disabled={googleLoading || loading}
          >
            {googleLoading ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <svg className="google-icon" width="18" height="18" viewBox="0 0 48 48">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
              </svg>
            )}
            <span>{mode === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}</span>
          </button>
        </div>

        <div className="auth-divider-line">
          <span>or continue with email</span>
        </div>

        {/* Alerts */}
        {errorMsg && (
          <div className="auth-alert-box error">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="auth-alert-box success">
            <CheckCircle2 size={16} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="auth-form-body">
          {mode === 'signup' && (
            <div className="auth-input-group">
              <label>Full Name</label>
              <div className="auth-input-wrapper">
                <UserIcon size={16} className="auth-input-icon" />
                <input
                  type="text"
                  name="name"
                  placeholder="e.g. Alex Henderson"
                  value={formData.name}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>
          )}

          <div className="auth-input-group">
            <label>Email Address</label>
            <div className="auth-input-wrapper">
              <Mail size={16} className="auth-input-icon" />
              <input
                type="email"
                name="email"
                placeholder="admin@hydropulse.io"
                value={formData.email}
                onChange={handleChange}
                required
              />
            </div>
          </div>

          {mode === 'signup' && (
            <div className="auth-input-group">
              <label>Phone Number (Optional)</label>
              <div className="auth-input-wrapper">
                <Phone size={16} className="auth-input-icon" />
                <input
                  type="tel"
                  name="phone"
                  placeholder="+91 98765 43210"
                  value={formData.phone}
                  onChange={handleChange}
                />
              </div>
            </div>
          )}

          <div className="auth-input-group">
            <label>Password</label>
            <div className="auth-input-wrapper">
              <Lock size={16} className="auth-input-icon" />
              <input
                type={showPassword ? 'text' : 'password'}
                name="password"
                placeholder="At least 6 characters"
                value={formData.password}
                onChange={handleChange}
                required
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <div className="auth-input-group">
              <label>Confirm Password</label>
              <div className="auth-input-wrapper">
                <Lock size={16} className="auth-input-icon" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="confirmPassword"
                  placeholder="Repeat your password"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  required
                />
              </div>
            </div>
          )}

          {/* Submit CTA */}
          <button type="submit" className="auth-submit-btn" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Processing...</span>
              </>
            ) : (
              <>
                <span>{mode === 'signup' ? 'Create Account & Sign In' : 'Sign In'}</span>
                <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        {/* Quick Demo Pre-fill for Convenience */}
        <div className="auth-demo-helper">
          <span>Need quick access?</span>
          <button type="button" onClick={handleUseDemoAdmin} className="auth-quick-link">
            Fill Default Admin (admin@hydropulse.io)
          </button>
        </div>
      </div>
    </div>
  );
};

export default AuthModal;
