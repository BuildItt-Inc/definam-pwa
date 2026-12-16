'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  Building2,
  Loader2,
} from 'lucide-react';
import Link from 'next/link';

import { orgLoginSchema, type OrgLoginFormValues } from '@/lib/validations/auth';
import { orgLogin, ApiError } from '@/lib/api/auth';
import { AnalyticsEvents } from '@/lib/analytics';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

export default function JoinPage() {
  const router = useRouter();
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OrgLoginFormValues>({
    resolver: zodResolver(orgLoginSchema),
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
  });

  async function onSubmit(values: OrgLoginFormValues) {
    setBannerError(null);
    setIsSubmitting(true);
    try {
      await orgLogin({
        access_code: values.access_code,
        student_name: values.student_name,
        user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      });
      sessionStorage.setItem('celebrate_login', '1');
      AnalyticsEvents.signup({ role: 'student_org', source: 'join' });
      AnalyticsEvents.codeRedeemed({ code_type: 'org', code_prefix: values.access_code.slice(0, 4) });
      router.push('/student');
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setBannerError(err.message || 'Invalid or already used access code');
      } else {
        setBannerError('Something went wrong. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthSplitShell mobileHeaderTitle="School student access" showMobileLogo={false}>
      <h1 className="hidden lg:block text-[32px] font-bold text-ink tracking-tight leading-tight mb-5">
        School student access
      </h1>

      {/* ── Info card ── */}
      <div className="mb-6 flex items-start gap-3 rounded-2xl bg-brand-tint border border-brand/15 px-4 py-3.5">
        <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-card border border-brand/15 text-brand mt-0.5">
          <Building2 size={16} strokeWidth={2} />
        </div>
        <div className="min-w-0">
          <p className="text-[14px] font-bold text-brand leading-snug">
            Your school paid for your access
          </p>
          <p className="mt-0.5 text-[13px] text-brand/85 leading-snug">
            Your code is your permanent login. No password needed.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        {/* ── Code label ── */}
        <label htmlFor="access-code" className="block text-[13.5px] font-semibold text-ink mb-1.5">
          Your access code
        </label>

        {/* ── Code input box ── */}
        <input
          id="access-code"
          type="text"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="characters"
          inputMode="text"
          placeholder="DA-0000-KX"
          className={[
            'w-full rounded-xl border bg-card px-4 py-3 outline-none mb-1.5',
            'font-mono text-[16px] font-bold tracking-[0.14em] uppercase transition-colors',
            errors.access_code
              ? 'border-danger text-danger placeholder:text-danger/30'
              : 'border-border-2 text-ink placeholder:text-faint focus:border-ink',
          ].join(' ')}
          {...register('access_code')}
        />

        {/* ── Field error ── */}
        {errors.access_code && (
          <p className="mb-3 ml-0.5 text-[12px] text-danger font-medium">
            {errors.access_code.message}
          </p>
        )}

        {/* ── Student Name ── */}
        <div className="flex flex-col gap-1.5 mt-3 mb-5 text-left">
          <label htmlFor="student_name" className="text-[13.5px] font-semibold text-ink">
            Your full name
          </label>
          <input
            id="student_name"
            type="text"
            autoComplete="name"
            placeholder="e.g. Chisom Okeke"
            className={`w-full rounded-xl border ${
              errors.student_name ? 'border-danger' : 'border-border-2 focus:border-ink'
            } bg-card px-4 py-3 text-[16px] sm:text-[14.5px] text-ink placeholder:text-faint focus:outline-none transition-colors`}
            {...register('student_name')}
          />
          {errors.student_name && (
            <p className="text-xs text-danger font-medium mt-0.5">
              {errors.student_name.message}
            </p>
          )}
          <p className="text-[12px] text-muted leading-tight">
            Only needed the first time you use this code.
          </p>
        </div>

        {/* ── Error banner ── */}
        {bannerError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 px-4 py-3.5 rounded-xl bg-danger-bg border border-danger/25 text-danger text-[13px] font-medium leading-snug mb-4"
          >
            <AlertCircle
              size={16}
              strokeWidth={2}
              className="flex-shrink-0 mt-0.5"
              aria-hidden
            />
            {bannerError}
          </div>
        )}

        {/* ── Mobile steps ── */}
        <div className="lg:hidden mb-6">
          <p className="text-[13px] font-bold text-ink mb-3">How it works</p>
          <ol className="space-y-2.5">
            {([
              'Your school gave you a unique code.',
              'Enter it to open your learning dashboard.',
              'This device stays signed in automatically.',
            ] as const).map((text, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="w-5 text-[13px] font-bold text-faint tabular-nums flex-shrink-0">
                  {i + 1}
                </span>
                <span className="text-[13.5px] text-muted leading-snug">{text}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* ── Submit ── */}
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[50px] bg-ink text-on-ink rounded-full font-semibold text-[15px] flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.985] transition-all disabled:opacity-60 mb-5"
        >
          {isSubmitting ? (
            <>
              <Loader2 size={18} className="animate-spin" aria-hidden />
              Verifying…
            </>
          ) : (
            'Enter Recall'
          )}
        </button>

        <p className="text-center text-[13.5px] text-muted">
          Not with a school?{' '}
          <Link
            href="/login"
            className="font-semibold text-brand underline underline-offset-2 hover:text-brand-dark"
          >
            Individual login
          </Link>
        </p>
      </form>
    </AuthSplitShell>
  );
}
