import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive'
];

const createProvider = () => {
  const p = new GoogleAuthProvider();
  SCOPES.forEach((scope) => p.addScope(scope));
  // Note: Avoid forcing prompt: 'consent select_account' on every login so Google remembers the account
  p.setCustomParameters({
    prompt: 'select_account'
  });
  return p;
};

const TOKEN_STORAGE_KEY = 'pea_fang_google_access_token';
const TOKEN_EXPIRY_KEY = 'pea_fang_google_token_expiry';

let isSigningIn = false;
let cachedAccessToken: string | null = (() => {
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
    if (token && expiry) {
      if (Date.now() < parseInt(expiry, 10)) {
        return token;
      } else {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(TOKEN_EXPIRY_KEY);
      }
    }
  } catch (e) {
    // Ignore localStorage errors
  }
  return null;
})();

const saveTokenToStorage = (token: string) => {
  cachedAccessToken = token;
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    // Google OAuth access tokens typically last ~3500-3600 seconds. Save 55 mins expiry.
    localStorage.setItem(TOKEN_EXPIRY_KEY, (Date.now() + 55 * 60 * 1000).toString());
  } catch (e) {
    console.error('Failed to save token to storage', e);
  }
};

const clearTokenFromStorage = () => {
  cachedAccessToken = null;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
  } catch (e) {
    // Ignore
  }
};

// Initialize auth state listener
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      // Check stored token first
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else {
        const storedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
        const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
        if (storedToken && expiry && Date.now() < parseInt(expiry, 10)) {
          cachedAccessToken = storedToken;
          if (onAuthSuccess) onAuthSuccess(user, storedToken);
        } else if (!isSigningIn) {
          if (onAuthFailure) onAuthFailure();
        }
      }
    } else {
      clearTokenFromStorage();
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  try {
    isSigningIn = true;
    const provider = createProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('ไม่สามารถรับ Access Token จาก Google ได้ กรุณาลองใหม่อีกครั้ง');
    }

    saveTokenToStorage(credential.accessToken);
    return { user: result.user, accessToken: credential.accessToken };
  } catch (error: any) {
    // Gracefully handle user cancelling or closing the popup
    if (
      error?.code === 'auth/popup-closed-by-user' ||
      error?.code === 'auth/cancelled-popup-request' ||
      error?.code === 'auth/user-cancelled' ||
      error?.message?.includes('popup-closed-by-user')
    ) {
      // User closed the popup intentionally
      return null;
    }
    console.error('Google Sign-in error:', error);
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  if (cachedAccessToken) return cachedAccessToken;
  try {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
    if (token && expiry && Date.now() < parseInt(expiry, 10)) {
      cachedAccessToken = token;
      return token;
    }
  } catch (e) {
    // Ignore
  }
  return null;
};

export const setCachedAccessToken = (token: string | null) => {
  if (token) {
    saveTokenToStorage(token);
  } else {
    clearTokenFromStorage();
  }
};

export const logoutGoogle = async () => {
  await signOut(auth);
  clearTokenFromStorage();
};

