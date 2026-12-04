import React, { useState } from 'react';
import { Lock, Mail, AlertTriangle, Key, Eye, EyeOff } from 'lucide-react';
import PosVirtualKeypad from './PosVirtualKeypad';

interface LoginViewProps {
  onLogin: (session: any) => void;
}

export default function LoginView({ onLogin }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [view, setView] = useState<'login' | 'forgot'>('login');
  const [resetMessage, setResetMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Pop-up keypad state: null by default (no keyboard visible on page load).
  // Pops up only when user clicks/taps a textbox.
  const [activeKeypad, setActiveKeypad] = useState<{
    field: 'email' | 'password';
    label: string;
    mode: 'text' | 'password';
  } | null>(null);

  const executeLogin = async (overrideEmail?: string, overridePassword?: string) => {
    const targetEmail = (overrideEmail !== undefined ? overrideEmail : email).trim();
    const targetPassword = overridePassword !== undefined ? overridePassword : password;

    if (!targetEmail) {
      setError('Please enter your email address');
      setActiveKeypad({ field: 'email', label: 'Email Address', mode: 'text' });
      return;
    }
    if (!targetPassword) {
      setError('Please enter your password');
      setActiveKeypad({ field: 'password', label: 'Password', mode: 'password' });
      return;
    }

    setError('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: targetEmail, password: targetPassword })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Login failed. Please check credentials.');
      }

      onLogin(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveKeypad(null);
    executeLogin();
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setError('Please enter your email to receive reset instructions');
      return;
    }
    setError('');
    setResetMessage('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() })
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Reset failed');
      }

      setResetMessage(data.message);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 selection:bg-cyan-500">
      <div className="bg-white max-w-md w-full rounded-2xl shadow-2xl border border-slate-700 overflow-hidden animate-fade-in">
        
        {/* Brand Header */}
        <div className="pt-8 pb-4 px-6 text-center border-b border-slate-100 flex flex-col items-center justify-center">
          <img
            src="/logo.svg"
            alt="WashHub POS by Navya Ventures"
            className="w-56 max-w-full h-auto object-contain mx-auto select-none"
          />
          <p className="text-xs font-semibold text-slate-500 mt-2">
            Sign in with your registered credentials
          </p>
        </div>

        <div className="p-6 sm:p-8">
          {error && (
            <div className="mb-4 bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-semibold">{error}</span>
            </div>
          )}

          {resetMessage && (
            <div className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-xs sm:text-sm flex items-start gap-2">
              <Key className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="font-semibold">{resetMessage}</span>
            </div>
          )}

          {view === 'login' ? (
            <form onSubmit={handleFormSubmit} className="space-y-4">
              
              {/* Email Textbox Container - Click to pop up keyboard */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Email Address
                </label>
                <div
                  onClick={() => setActiveKeypad({ field: 'email', label: 'Email Address', mode: 'text' })}
                  className={`relative flex items-center border-2 rounded-xl bg-slate-50 transition cursor-pointer ${
                    activeKeypad?.field === 'email'
                      ? 'border-cyan-500 ring-2 ring-cyan-200 bg-white'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="pl-3.5 text-slate-400 pointer-events-none">
                    <Mail className="h-4 w-4" />
                  </div>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={email}
                    placeholder="tap to type email..."
                    className="w-full pl-2.5 pr-3 py-2.5 bg-transparent text-slate-900 font-medium text-sm outline-none cursor-pointer placeholder:text-slate-400"
                  />
                  {activeKeypad?.field === 'email' && (
                    <span className="animate-pulse w-2 h-4 bg-cyan-500 mr-3 rounded-xs" />
                  )}
                </div>
              </div>

              {/* Password Textbox Container - Click to pop up keyboard */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveKeypad(null);
                      setView('forgot');
                    }}
                    className="text-xs font-semibold text-cyan-600 hover:text-cyan-500 cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div
                  onClick={() => setActiveKeypad({ field: 'password', label: 'Password', mode: 'password' })}
                  className={`relative flex items-center border-2 rounded-xl bg-slate-50 transition cursor-pointer ${
                    activeKeypad?.field === 'password'
                      ? 'border-cyan-500 ring-2 ring-cyan-200 bg-white'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="pl-3.5 text-slate-400 pointer-events-none">
                    <Lock className="h-4 w-4" />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    readOnly
                    tabIndex={-1}
                    value={password}
                    placeholder="tap to type password..."
                    className="w-full pl-2.5 pr-2 py-2.5 bg-transparent text-slate-900 font-medium text-sm outline-none cursor-pointer placeholder:text-slate-400 font-mono"
                  />
                  {activeKeypad?.field === 'password' && (
                    <span className="animate-pulse w-2 h-4 bg-cyan-500 mr-2 rounded-xs" />
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowPassword(!showPassword);
                    }}
                    className="pr-3 pl-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-2 py-2.5 px-4 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 active:scale-[0.99] shadow-md disabled:opacity-50 transition cursor-pointer flex items-center justify-center gap-2"
              >
                {isLoading ? 'Signing In...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Registered Email Address
                </label>
                <div
                  onClick={() => setActiveKeypad({ field: 'email', label: 'Email Address', mode: 'text' })}
                  className={`relative flex items-center border-2 rounded-xl bg-slate-50 transition cursor-pointer ${
                    activeKeypad?.field === 'email'
                      ? 'border-cyan-500 ring-2 ring-cyan-200 bg-white'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="pl-3.5 text-slate-400 pointer-events-none">
                    <Mail className="h-4 w-4" />
                  </div>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={email}
                    placeholder="tap to type email..."
                    className="w-full pl-2.5 pr-3 py-2.5 bg-transparent text-slate-900 font-medium text-sm outline-none cursor-pointer"
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Enter your email to receive a password reset link.
                </p>
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-700 transition cursor-pointer"
                >
                  {isLoading ? 'Sending...' : 'Send Reset Link'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveKeypad(null);
                    setView('login');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  Back to Login
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* POP-UP KEYBOARD (Opens only when user clicks/taps a textbox) */}
      {activeKeypad && (
        <PosVirtualKeypad
          isOpen={true}
          mode={activeKeypad.mode}
          fieldName={activeKeypad.label}
          value={activeKeypad.field === 'email' ? email : password}
          onChange={(newVal) => {
            if (activeKeypad.field === 'email') {
              setEmail(newVal);
            } else {
              setPassword(newVal);
            }
          }}
          onClose={() => setActiveKeypad(null)}
          onNext={() => {
            if (activeKeypad.field === 'email') {
              setActiveKeypad({ field: 'password', label: 'Password', mode: 'password' });
            } else {
              setActiveKeypad(null);
            }
          }}
        />
      )}
    </div>
  );
}


