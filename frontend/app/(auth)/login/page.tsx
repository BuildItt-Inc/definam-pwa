'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Eye, EyeOff, Info, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { loginSchema, type LoginFormValues } from '@/lib/validations/auth';
import { loginUser, logout, ApiError } from '@/lib/api/auth';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

// ── Status banner (password reset or single-session logout notice) ────────
function AuthNoticeBanner() {
  const searchParams = useSearchParams();
  const reset = searchParams.get('reset');
  const reason = searchParams.get('reason');

  if (reset === '1') {
    return (
      <div
        role="status"
        className="mb-5 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-brand-tint border border-brand/25 text-brand text-sm font-medium"
      >
        <CheckCircle2 size={16} strokeWidth={2.2} className="flex-shrink-0" aria-hidden />
        <span>Password updated. Sign in with your new password.</span>
      </div>
    );
  }

  if (reason === 'logged_in_elsewhere') {
    return (
      <div
        role="alert"
        className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-warn-bg border border-warn/25 text-warn text-xs sm:text-sm font-medium leading-snug"
      >
        <ShieldAlert size={16} strokeWidth={2} className="flex-shrink-0 mt-0.5" aria-hidden />
        <span>
          <strong>New sign-in detected.</strong> Your account is currently active on another device. For security reasons, only one active session is permitted at a time. Please sign in again below to continue your learning on this device.
        </span>
      </div>
    );
  }

  if (reason === 'session_expired') {
    return (
      <div
        role="alert"
        className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-warn-bg border border-warn/25 text-warn text-xs sm:text-sm font-medium leading-snug"
      >
        <Info size={16} strokeWidth={2} className="flex-shrink-0 mt-0.5" aria-hidden />
        <span>Your session expired. Please sign in again to continue your study streak.</span>
      </div>
    );
  }

  return null;
}

function LoginContent() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
  });

  async function onSubmit(values: LoginFormValues) {
    setBannerError(null);
    setIsSubmitting(true);
    try {
      const { role } = await loginUser({
        username_or_email: values.username.trim(),
        password: values.password,
      });
      if (role === 'admin') {
        setBannerError('Use the admin portal to sign in as an administrator.');
        try { await logout(); } catch { /* ignore */ }
        return;
      }
      sessionStorage.setItem('celebrate_login', '1');
      router.push('/student');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setBannerError('Wrong username or password. Please try again.');
      } else {
        setBannerError('Something went wrong. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthSplitShell>
      {/* Page header */}
      <h1 className="text-[28px] sm:text-[32px] font-bold text-ink tracking-tight mb-1.5 leading-tight">
        Welcome back
      </h1>
      <p className="text-[14.5px] text-muted mb-6">
        Sign in to keep your streak going.
      </p>

      {/* Status / reset success / logout notice */}
      <Suspense fallback={null}>
        <AuthNoticeBanner />
      </Suspense>

      {/* Global error banner */}
      {bannerError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-danger/25 bg-danger-bg px-4 py-3 text-[13.5px] text-danger font-medium"
        >
          {bannerError}
        </div>
      )}

      {/* Sign in form */}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        {/* Username */}
        <div>
          <label htmlFor="username" className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Username
          </label>
          <input
            id="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="e.g. chisom123"
            className={`w-full rounded-xl border ${
              errors.username ? 'border-danger' : 'border-border-2'
            } bg-card px-4 py-3 text-[16px] sm:text-[14.5px] text-ink placeholder:text-faint focus:border-ink focus:ring-1 focus:ring-ink/10 focus:outline-none transition-all touch-manipulation`}
            {...register('username')}
          />
          {errors.username && (
            <p className="mt-1 text-xs text-danger font-medium">{errors.username.message}</p>
          )}
        </div>

        {/* Password */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="password" className="text-[13.5px] font-semibold text-ink">
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-[13px] font-semibold text-brand underline underline-offset-2 hover:text-brand-dark"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Your password"
              className={`w-full rounded-xl border ${
                errors.password ? 'border-danger' : 'border-border-2'
              } bg-card px-4 py-3 pr-11 text-[16px] sm:text-[14.5px] text-ink placeholder:text-faint focus:border-ink focus:ring-1 focus:ring-ink/10 focus:outline-none transition-all touch-manipulation`}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-faint hover:text-ink transition-colors"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={18} strokeWidth={2} /> : <Eye size={18} strokeWidth={2} />}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1 text-xs text-danger font-medium">{errors.password.message}</p>
          )}
        </div>

        {/* Submit CTA — Ink pill */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full mt-2 min-h-[50px] rounded-full bg-ink text-on-ink font-semibold text-[15px] flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all disabled:opacity-60"
        >
          {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : 'Sign in'}
        </button>
      </form>

      {/* Divider */}
      <div className="relative my-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-[12px]">
          <span className="bg-bg-0 px-3 font-medium text-muted">
            New to Recall?
          </span>
        </div>
      </div>

      {/* Access code CTA */}
      <Link
        href="/register"
        className="w-full min-h-[48px] rounded-full border border-border bg-bg-2/80 py-3 text-[14.5px] font-semibold text-ink hover:bg-bg-2 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
      >
        <KeyRound size={15} strokeWidth={2} className="text-muted" />
        <span>I have an access code</span>
      </Link>

      {/* Get access link */}
      <div className="text-center mt-5">
        <Link
          href="/pay/individual"
          className="text-[14px] font-semibold text-brand hover:text-brand-dark transition-colors"
        >
          Get access
        </Link>
      </div>

      {/* Admin link */}
      <div className="text-center mt-8">
        <Link
          href="/admin/login"
          className="text-[12.5px] text-muted underline underline-offset-2 hover:text-ink transition-colors"
        >
          School administrator portal
        </Link>
      </div>
    </AuthSplitShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
