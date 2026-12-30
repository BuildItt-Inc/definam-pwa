'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Loader2,
  Lock,
} from 'lucide-react';

import { initializeIndividualPayment, PaymentError } from '@/lib/api/payment';
import { PublicFlowHeader } from '@/components/auth/PublicFlowHeader';

const individualPaySchema = z.object({
  email: z
    .string()
    .min(1, 'Email is required')
    .email('Please enter a valid email address'),
});

type IndividualPayFormValues = z.infer<typeof individualPaySchema>;

function IndividualPayContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialTermsParam = searchParams.get('terms');
  const [selectedTerms, setSelectedTerms] = useState<number>(
    initialTermsParam === '3' ? 3 : 1
  );
  const [isLoading, setIsLoading] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<IndividualPayFormValues>({
    resolver: zodResolver(individualPaySchema),
    mode: 'onSubmit',
    reValidateMode: 'onSubmit',
  });

  async function onSubmit(values: IndividualPayFormValues) {
    setBannerError(null);
    setIsLoading(true);
    try {
      const data = await initializeIndividualPayment(values.email, selectedTerms);
      sessionStorage.setItem('payment_ref', data.reference);
      sessionStorage.setItem('payment_type', 'individual');
      window.location.href = data.authorization_url;
    } catch (err) {
      if (err instanceof PaymentError) {
        setBannerError('Could not initialise payment. Please try again.');
      } else {
        setBannerError('Something went wrong. Please try again.');
      }
      setIsLoading(false);
    }
  }

  const isThreeTerms = selectedTerms === 3;
  const priceDisplay = isThreeTerms ? '₦5,100' : '₦2,000';
  const termSummaryLabel = isThreeTerms ? '3 terms · 360 days' : '1 term · 120 days';

  return (
    <div className="min-h-screen bg-bg-0 text-ink flex flex-col">
      <PublicFlowHeader />

      {/* ── Mobile App bar ─────────────────────────────────────────────────── */}
      <header className="lg:hidden sticky top-0 z-20 flex items-center gap-3 px-4 h-[56px] bg-bg-0/95 backdrop-blur-sm max-w-md mx-auto w-full">
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.history.length > 1) {
              router.back();
            } else {
              router.push('/');
            }
          }}
          aria-label="Go back"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card text-ink hover:bg-bg-2 active:scale-95 transition-all"
        >
          <ArrowLeft size={17} strokeWidth={2.2} />
        </button>
        <span className="text-[16px] font-bold text-ink tracking-tight">
          Get access
        </span>
      </header>

      {/* ── Main content ───────────────────────────────────────────────────── */}
      <main className="px-5 pt-4 pb-12 max-w-md lg:max-w-5xl lg:px-7 lg:pt-10 mx-auto w-full flex-1">
        <h1 className="text-[28px] lg:text-[34px] font-bold text-ink tracking-tight leading-tight mb-1.5">
          Choose your plan
        </h1>
        <p className="text-[14px] lg:text-[15px] text-muted mb-6 lg:mb-8 leading-snug">
          Pay once. No auto-renew, no surprise charges.
        </p>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="lg:grid lg:grid-cols-[1.22fr_1fr] lg:gap-8 lg:items-start">
          {/* ── Left Column: Plan Options & Included Features ───────────────── */}
          <div className="space-y-6">
            <div className="space-y-3" role="radiogroup" aria-label="Subscription plan">
              {/* 1 Term */}
              <div
                onClick={() => setSelectedTerms(1)}
                role="radio"
                aria-checked={selectedTerms === 1}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') setSelectedTerms(1);
                }}
                className={`relative flex items-center justify-between p-4 sm:p-5 rounded-2xl border-2 transition-all cursor-pointer active:scale-[0.99] ${
                  selectedTerms === 1
                    ? 'border-ink bg-card shadow-2xs'
                    : 'border-border bg-card hover:border-border-2'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${
                      selectedTerms === 1
                        ? 'bg-ink text-on-ink'
                        : 'border-2 border-border-2'
                    }`}
                  >
                    {selectedTerms === 1 && <Check size={12} strokeWidth={3} />}
                  </div>
                  <div>
                    <span className="block text-[16px] font-bold text-ink leading-tight">
                      1 term
                    </span>
                    <span className="block text-[13px] text-muted mt-0.5">
                      120 days of full access
                    </span>
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <span className="block text-[20px] font-bold text-ink leading-tight tabular-nums">
                    ₦2,000
                  </span>
                  <span className="block text-[11.5px] text-muted mt-0.5">
                    about ₦17 a day
                  </span>
                </div>
              </div>

              {/* 3 Terms */}
              <div
                onClick={() => setSelectedTerms(3)}
                role="radio"
                aria-checked={selectedTerms === 3}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') setSelectedTerms(3);
                }}
                className={`relative flex items-center justify-between p-4 sm:p-5 rounded-2xl border-2 transition-all cursor-pointer active:scale-[0.99] ${
                  selectedTerms === 3
                    ? 'border-ink bg-card shadow-2xs'
                    : 'border-border bg-card hover:border-border-2'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${
                      selectedTerms === 3
                        ? 'bg-ink text-on-ink'
                        : 'border-2 border-border-2'
                    }`}
                  >
                    {selectedTerms === 3 && <Check size={12} strokeWidth={3} />}
                  </div>
                  <div>
                    <span className="block text-[16px] font-bold text-ink leading-tight">
                      3 terms
                    </span>
                    <span className="block text-[13px] text-muted mt-0.5 hidden lg:block">
                      Three terms of full access
                    </span>
                    <span className="inline-block mt-1.5 px-2.5 py-0.5 rounded-full bg-brand-tint text-brand text-[11px] font-semibold tracking-tight">
                      Best value · Save ₦900
                    </span>
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <span className="block text-[20px] font-bold text-ink leading-tight tabular-nums">
                    ₦5,100
                  </span>
                  <span className="block text-[11.5px] text-muted mt-0.5">
                    ₦1,700 a term
                  </span>
                </div>
              </div>
            </div>

            {/* ── Included features ────────────────────────────────────────── */}
            <div className="rounded-2xl bg-bg-2 p-4 sm:p-5 mb-6 lg:mb-0">
              <p className="text-[13px] font-bold text-ink mb-3">Included</p>
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 lg:gap-x-5 lg:gap-y-2.5">
                <li className="flex items-start gap-2.5 text-[13.5px] text-ink font-medium leading-snug">
                  <Check size={15} strokeWidth={2.5} className="text-brand flex-shrink-0 mt-0.5" />
                  <span>Full secondary curriculum, SS1 to SS3</span>
                </li>
                <li className="flex items-start gap-2.5 text-[13.5px] text-ink font-medium leading-snug">
                  <Check size={15} strokeWidth={2.5} className="text-brand flex-shrink-0 mt-0.5" />
                  <span>Zikora, your AI tutor</span>
                </li>
                <li className="flex items-start gap-2.5 text-[13.5px] text-ink font-medium leading-snug">
                  <Check size={15} strokeWidth={2.5} className="text-brand flex-shrink-0 mt-0.5" />
                  <span>Daily review reminders (Day 1, 3, 7)</span>
                </li>
                <li className="flex items-start gap-2.5 text-[13.5px] text-ink font-medium leading-snug">
                  <Check size={15} strokeWidth={2.5} className="text-brand flex-shrink-0 mt-0.5" />
                  <span>One access code works on one device</span>
                </li>
              </ul>
            </div>
          </div>

          {/* ── Right Column: Order Summary + Payment Form ─────────────────── */}
          <div className="lg:rounded-3xl lg:border lg:border-border lg:bg-card lg:p-6 lg:shadow-sm lg:sticky lg:top-8">
            {/* Desktop Order Summary Header */}
            <div className="hidden lg:block mb-5 pb-4 border-b border-border">
              <h2 className="text-[16px] font-bold text-ink mb-3">Order summary</h2>
              <div className="flex items-center justify-between text-[13.5px] text-muted mb-3">
                <span>{termSummaryLabel}</span>
                <span className="font-semibold text-ink tabular-nums">{priceDisplay}</span>
              </div>
              <div className="border-t border-border pt-3 flex items-center justify-between">
                <span className="text-[14px] font-bold text-ink">Total</span>
                <span className="text-[24px] font-bold text-ink tracking-tight tabular-nums">
                  {priceDisplay}
                </span>
              </div>
            </div>

            <div className="mb-5">
              <label htmlFor="email" className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Email address
              </label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                placeholder="you@example.com"
                className={`w-full h-[48px] rounded-xl border bg-card px-3.5 text-[16px] sm:text-[14px] text-ink placeholder:text-faint focus:border-ink focus:ring-1 focus:ring-ink/10 outline-none transition-all ${
                  errors.email ? 'border-danger focus:border-danger' : 'border-border-2'
                }`}
                {...register('email')}
              />
              {errors.email ? (
                <p className="text-xs text-danger mt-1.5 font-medium">{errors.email.message}</p>
              ) : (
                <p className="text-[12px] text-muted mt-1.5 leading-snug">
                  Your access code is sent here. Check spam if you don&apos;t see it.
                </p>
              )}
            </div>

            {bannerError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-danger-bg border border-danger/25 text-danger text-[13px] font-medium leading-snug mb-5"
              >
                <AlertCircle size={16} strokeWidth={2} className="flex-shrink-0 mt-0.5" aria-hidden />
                {bannerError}
              </div>
            )}

            {/* Mobile Total Row */}
            <div className="lg:hidden border-t border-border pt-4 mb-4 flex items-center justify-between">
              <span className="text-[15px] font-semibold text-muted">Total</span>
              <span className="text-[22px] font-bold text-ink tracking-tight tabular-nums">
                {priceDisplay}
              </span>
            </div>

            {/* CTA button — Ink pill */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-[50px] rounded-full bg-ink text-on-ink font-semibold text-[15px] flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all disabled:opacity-60 mb-3 cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 size={18} className="animate-spin" aria-hidden />
                  Initialising payment…
                </>
              ) : (
                <>
                  <Lock size={15} strokeWidth={2.2} aria-hidden />
                  Pay {priceDisplay}
                </>
              )}
            </button>

            <p className="text-center text-[11.5px] text-muted leading-relaxed mb-4 max-w-xs mx-auto">
              Card · Bank transfer · USSD. Your access period starts when you activate your code, not when you pay.
            </p>

            <div className="text-center text-[13px] text-muted pt-1 lg:pt-0">
              Already have a code?{' '}
              <Link
                href="/register"
                className="font-semibold text-brand hover:underline underline-offset-2"
              >
                Create your account
              </Link>
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}

export default function IndividualPayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-bg-0 flex items-center justify-center">
          <Loader2 size={32} className="animate-spin text-ink" />
        </div>
      }
    >
      <IndividualPayContent />
    </Suspense>
  );
}
