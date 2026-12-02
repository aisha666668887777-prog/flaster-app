import React, { useState, useEffect } from 'react';
import {
  Mail,
  User,
  Phone,
  Sparkles,
  X,
  CheckCircle2,
  Clock,
  RefreshCw,
  Lock,
  AlertTriangle,
  ShieldCheck,
  KeyRound,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { doc, setDoc } from 'firebase/firestore';
import { Language, CustomerProfile } from '../types';
import { signInWithGoogle } from '../firebase/auth';
import { auth, db } from '../firebase/config';
import { fetchUserProfileFromFirestore } from '../firebase/db';
import { trackAnalyticsEvent } from '../utils/analytics';

export interface MagicLinkVerifiedPayload {
  email: string;
  phone: string;
  verifiedAt: string;
  verificationProof: string;
}

interface CustomerAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Language;
  onAuthSuccess: (profile: CustomerProfile, bonusAwarded: boolean) => void;
  initialProfile?: CustomerProfile | null;
  requireVerificationNotice?: boolean;
  magicLinkVerifiedResult?: MagicLinkVerifiedPayload | null;
  onClearMagicLinkResult?: () => void;
}

interface VerificationConfigInfo {
  emailConfigured: boolean;
  emailProvider: 'Resend' | 'SMTP' | 'unconfigured' | 'resend' | 'smtp' | 'none';
  domainVerified: boolean;
  isTestSenderOnly: boolean;
  missingForEmail: string[];
  codeTtlMinutes: number;
  maxAttemptsPerHour: number;
}

export const CustomerAuthModal: React.FC<CustomerAuthModalProps> = ({
  isOpen,
  onClose,
  lang,
  onAuthSuccess,
  initialProfile,
  requireVerificationNotice = false,
  magicLinkVerifiedResult = null,
  onClearMagicLinkResult,
}) => {
  const isArabic = lang === 'ar';

  const [step, setStep] = useState<'input' | 'email_code' | 'profile' | 'welcome'>('input');

  // Required Email & Phone (phone is required, stored, and explicitly marked as "not verified")
  const [emailInput, setEmailInput] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [expiresAtIso, setExpiresAtIso] = useState<string | null>(null);

  // Verified state (never trusted from UI alone; carries server-issued verificationProof or Firebase Google Auth)
  const [verifiedMethod, setVerifiedMethod] = useState<'email' | 'google' | null>(null);
  const [verifiedAtIso, setVerifiedAtIso] = useState<string | null>(null);
  const [verificationProof, setVerificationProof] = useState<string | undefined>(undefined);

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [verifiedEmailAddress, setVerifiedEmailAddress] = useState('');

  // Server config readiness & UI state
  const [configInfo, setConfigInfo] = useState<VerificationConfigInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const resetFormState = () => {
    setStep('input');
    setEmailInput('');
    setPhoneNumber('');
    setNormalizedPhone('');
    setEmailOtpCode('');
    setExpiresAtIso(null);
    setVerifiedMethod(null);
    setVerifiedAtIso(null);
    setVerificationProof(undefined);
    setFullName('');
    setVerifiedEmailAddress('');
    setErrorMsg(null);
    setInfoMsg(null);
  };

  useEffect(() => {
    if (initialProfile) {
      setFullName(initialProfile.name || '');
      setVerifiedEmailAddress(initialProfile.email || '');
      setEmailInput(initialProfile.email || '');
      setPhoneNumber((initialProfile.phone || '').replace(/^\+?971/, '').trim());
    } else {
      // Signed out: never remember previous account's email, phone, or verification state
      resetFormState();
    }
  }, [initialProfile]);

  useEffect(() => {
    if (isOpen && !initialProfile && !magicLinkVerifiedResult) {
      resetFormState();
    }
  }, [isOpen, initialProfile, magicLinkVerifiedResult]);

  // If App.tsx verified a magic link on load, transition directly to verified profile step
  useEffect(() => {
    if (!isOpen || !magicLinkVerifiedResult) return;
    setVerifiedMethod('email');
    setVerifiedEmailAddress(magicLinkVerifiedResult.email);
    setEmailInput(magicLinkVerifiedResult.email);
    setNormalizedPhone(magicLinkVerifiedResult.phone);
    setPhoneNumber(magicLinkVerifiedResult.phone.replace(/^\+?971/, '').trim());
    setVerifiedAtIso(magicLinkVerifiedResult.verifiedAt);
    setVerificationProof(magicLinkVerifiedResult.verificationProof);
    setErrorMsg(null);
    setStep('profile');
    onClearMagicLinkResult?.();
  }, [isOpen, magicLinkVerifiedResult, onClearMagicLinkResult]);

  // Load non-secret server readiness flags when modal opens (never pretend email works when unconfigured)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch('/api/auth/verification-config-status')
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.success && data.config) {
          setConfigInfo({
            emailConfigured: Boolean(data.config.emailConfigured),
            emailProvider: data.config.emailProvider || 'none',
            domainVerified: data.config.domainVerified !== false,
            isTestSenderOnly: Boolean(data.config.isTestSenderOnly),
            missingForEmail: Array.isArray(data.config.missingForEmail) ? data.config.missingForEmail : [],
            codeTtlMinutes: Number(data.config.codeTtlMinutes) || 10,
            maxAttemptsPerHour: Number(data.config.maxAttemptsPerHour) || 5,
          });
        }
      })
      .catch(() => {
        // Ignore transient network check error until submit
      });

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose]);

  const formatPhoneE164 = (raw: string): string => {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) return `+${digits.slice(2)}`;
    if (digits.startsWith('971')) return `+${digits}`;
    if (digits.startsWith('0') && digits.length === 10) return `+971${digits.slice(1)}`;
    if (digits.length === 9 && digits.startsWith('5')) return `+971${digits}`;
    return `+${digits}`;
  };

  const isPhoneValid = (raw: string): boolean => {
    const digits = raw.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 15;
  };

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const user = await signInWithGoogle();
      const nowIso = new Date().toISOString();

      // Load saved customer profile from Firestore first so returning users are never asked for their phone again
      let savedDoc: Awaited<ReturnType<typeof fetchUserProfileFromFirestore>> = null;
      if (user.uid) {
        try {
          savedDoc = await fetchUserProfileFromFirestore(user.uid);
        } catch {
          savedDoc = null;
        }
      }

      const existingPhone =
        savedDoc?.phone || user.phone || initialProfile?.phone || formatPhoneE164(phoneNumber);
      const displayName =
        savedDoc?.name ||
        user.displayName ||
        user.email?.split('@')[0] ||
        (isArabic ? 'عميل فلاستر' : 'Flaster Customer');

      setVerifiedMethod('google');
      setVerifiedEmailAddress(user.email || '');
      setEmailInput(user.email || '');
      setFullName(displayName);
      setVerifiedAtIso(nowIso);

      // Phone number is required ONLY on first-ever sign-in when missing from Firestore
      if (!existingPhone || !isPhoneValid(existingPhone)) {
        setIsLoading(false);
        setStep('profile');
        return;
      }

      const formattedPhone = formatPhoneE164(existingPhone);
      setNormalizedPhone(formattedPhone);
      trackAnalyticsEvent('sign_in', { userId: user.uid || user.email || undefined });
      await completeAuth(0, {
        verifiedEmail: user.email || '',
        phone: formattedPhone,
        name: displayName,
        method: 'google',
        verifiedAt: nowIso,
        existingAddresses: savedDoc?.savedAddresses,
        existingJoinedAt: savedDoc?.createdAt,
      });
      setIsLoading(false);
    } catch (err: unknown) {
      setIsLoading(false);
      setErrorMsg(
        err instanceof Error ? err.message : isArabic ? 'فشل تسجيل الدخول عبر Google' : 'Google sign-in failed'
      );
    }
  };

  const handleStartEmailVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg(isArabic ? 'يرجى إدخال بريد إلكتروني صحيح' : 'Please enter a valid email address');
      return;
    }
    if (!isPhoneValid(phoneNumber)) {
      setErrorMsg(
        isArabic
          ? 'رقم الهاتف مطلوب للتواصل عند الطلب (مثال: 50 123 4567)'
          : 'A valid mobile phone number is required (e.g. 50 123 4567)'
      );
      return;
    }

    setErrorMsg(null);
    setInfoMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/email-verify/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          phone: phoneNumber.trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.notConfigured || data.domainNotVerified) {
          setConfigInfo((prev) => ({
            emailConfigured: false,
            emailProvider: 'none',
            domainVerified: false,
            isTestSenderOnly: false,
            missingForEmail: Array.isArray(data.missingVars) ? data.missingVars : prev?.missingForEmail || [],
            codeTtlMinutes: 10,
            maxAttemptsPerHour: 5,
          }));
        }
        throw new Error(
          data.error ||
            (isArabic
              ? 'تعذر إرسال رسالة التحقق حالياً.'
              : 'Unable to send verification email right now.')
        );
      }

      setVerifiedEmailAddress(cleanEmail);
      setNormalizedPhone(data.phone || formatPhoneE164(phoneNumber));
      setExpiresAtIso(data.expiresAt || null);
      setEmailOtpCode('');
      setStep('email_code');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send verification email');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmEmailCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = emailOtpCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setErrorMsg(isArabic ? 'يرجى إدخال الرمز المكون من 6 أرقام' : 'Please enter the 6-digit code');
      return;
    }

    setErrorMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/email-verify/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: verifiedEmailAddress || emailInput.trim().toLowerCase(),
          code: cleanCode,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || (isArabic ? 'رمز التحقق غير صحيح' : 'Invalid verification code'));
      }

      const finalEmail = data.verifiedEmail || verifiedEmailAddress || emailInput.trim().toLowerCase();
      const finalPhone = data.phone || normalizedPhone || formatPhoneE164(phoneNumber);
      const verifiedAt = data.verifiedAt || new Date().toISOString();

      setVerifiedMethod('email');
      setVerifiedEmailAddress(finalEmail);
      setNormalizedPhone(finalPhone);
      setVerifiedAtIso(verifiedAt);
      setVerificationProof(typeof data.verificationProof === 'string' ? data.verificationProof : undefined);
      trackAnalyticsEvent('email_verified');

      if (initialProfile?.name && finalPhone) {
        trackAnalyticsEvent('sign_in');
        await completeAuth(0, {
          verifiedEmail: finalEmail,
          phone: finalPhone,
          name: initialProfile.name,
          method: 'email',
          proof: data.verificationProof,
          verifiedAt,
        });
      } else {
        setStep('profile');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedMethod) {
      setErrorMsg(
        isArabic ? 'يجب توثيق البريد الإلكتروني أولاً' : 'Email verification is required first'
      );
      return;
    }
    if (!fullName.trim()) {
      setErrorMsg(isArabic ? 'يرجى كتابة الاسم الكريم' : 'Please enter your full name');
      return;
    }

    const effectivePhone = normalizedPhone || formatPhoneE164(phoneNumber);
    if (!effectivePhone || !isPhoneValid(effectivePhone)) {
      setErrorMsg(
        isArabic
          ? 'رقم الهاتف مطلوب لحفظ الحساب وإتمام الطلبات'
          : 'Mobile phone number is required to save your account and place orders'
      );
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);

    const customerKey = verifiedEmailAddress.trim().toLowerCase() || effectivePhone;
    let pointsAwardedNow = 0;

    try {
      const res = await fetch('/api/loyalty/register-bonus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: customerKey,
          customerName: fullName.trim(),
        }),
      });
      const data = await res.json();
      if (data.success && typeof data.pointsAwarded === 'number') {
        pointsAwardedNow = data.pointsAwarded;
      }
    } catch {
      pointsAwardedNow = 0;
    }

    setIsLoading(false);
    setStep('welcome');

    try {
      confetti({
        particleCount: 80,
        spread: 75,
        origin: { y: 0.55 },
        colors: ['#F59E0B', '#DC2626', '#059669', '#FFD700'],
      });
    } catch {
      // ignore confetti error
    }

    setTimeout(() => {
      trackAnalyticsEvent('sign_up_completed');
      void completeAuth(pointsAwardedNow, {
        verifiedEmail: verifiedEmailAddress.trim().toLowerCase(),
        phone: effectivePhone,
        name: fullName.trim(),
        method: verifiedMethod,
        proof: verificationProof,
        verifiedAt: verifiedAtIso || new Date().toISOString(),
      });
    }, 1500);
  };

  const completeAuth = async (
    pointsAwardedNow: number,
    opts: {
      verifiedEmail: string;
      phone: string;
      name: string;
      method: 'email' | 'google';
      proof?: string;
      verifiedAt: string;
      existingAddresses?: CustomerProfile['savedAddresses'];
      existingJoinedAt?: string;
    }
  ) => {
    const uid = auth.currentUser?.uid || opts.verifiedEmail || opts.phone;
    const nowIso = new Date().toISOString();

    const profile: CustomerProfile = {
      id: uid,
      name: opts.name || initialProfile?.name || (isArabic ? 'عميل فلاستر' : 'Flaster Customer'),
      phone: opts.phone,
      email: opts.verifiedEmail,
      // Explicitly marked as NOT verified since we verify via Email / Google (no SMS/WhatsApp OTP)
      phoneVerified: false,
      emailVerified: true,
      emailVerifiedAt: opts.verifiedAt,
      verificationMethod: opts.method,
      verificationProof: opts.proof || verificationProof,
      savedAddresses:
        (opts.existingAddresses && opts.existingAddresses.length > 0
          ? opts.existingAddresses
          : initialProfile?.savedAddresses) || [
          {
            id: 'addr-home-default',
            label: isArabic ? 'البيت' : 'Home',
            type: 'home',
            street: isArabic ? 'شارع الشيخ راشد' : 'Sheikh Rashid Street',
            buildingOrVilla: isArabic ? 'فيلا 14' : 'Villa 14',
            city: isArabic ? 'رأس الخيمة' : 'Ras Al Khaimah',
            isDefault: true,
          },
        ],
      loyaltyPoints: (initialProfile?.loyaltyPoints || 90) + pointsAwardedNow,
      welcomeBonusClaimed: false,
      completedOrdersCount: initialProfile?.completedOrdersCount || 0,
      joinedAt: opts.existingJoinedAt || initialProfile?.joinedAt || nowIso,
    };

    if (auth.currentUser) {
      try {
        await setDoc(
          doc(db, 'users', auth.currentUser.uid),
          {
            uid: auth.currentUser.uid,
            name: profile.name.slice(0, 120),
            phone: profile.phone.slice(0, 32),
            phoneVerified: false,
            email: profile.email.slice(0, 200),
            emailVerified: true,
            emailVerifiedAt: opts.verifiedAt,
            savedAddresses: profile.savedAddresses.slice(0, 10),
            createdAt: profile.joinedAt,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } catch {
        // Non-fatal; profile still stored locally and verified via HMAC proof
      }
    }

    onAuthSuccess(profile, pointsAwardedNow > 0);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/65 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md bg-white rounded-2xl shadow-elevation-4 border border-[#EAE4DC] overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header Banner */}
        <div className="bg-gradient-to-r from-[#7F1D1D] via-[#991B1B] to-[#B45309] p-6 text-white text-center relative overflow-hidden">
          <div className="absolute -top-12 -end-12 w-36 h-36 bg-amber-400/20 rounded-full blur-2xl pointer-events-none" />

          <button
            type="button"
            onClick={onClose}
            aria-label={isArabic ? 'إغلاق' : 'Close'}
            className="absolute top-3 end-3 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full bg-black/20 hover:bg-black/40 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-3 shadow-lg">
            {verifiedMethod ? (
              <ShieldCheck className="w-7 h-7 text-emerald-300" />
            ) : (
              <Mail className="w-7 h-7 text-amber-200" />
            )}
          </div>

          <h3 className="font-headline font-extrabold text-xl text-white">
            {step === 'welcome'
              ? isArabic
                ? 'تم توثيق بريدك بنجاح!'
                : 'Email Verified!'
              : isArabic
                ? 'تسجيل وتوثيق الحساب بالبريد الإلكتروني'
                : 'Verify Your Account by Email'}
          </h3>

          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/25 border border-amber-300/50 text-[11px] font-bold text-amber-100">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>
              {isArabic
                ? 'رمز من 6 أرقام أو رابط فوري — صالح 10 دقائق'
                : '6-digit code or one-click magic link — valid 10 min'}
            </span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-4">
          {requireVerificationNotice && step === 'input' && (
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 font-semibold flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {isArabic
                  ? 'يرجى توثيق بريدك الإلكتروني وإدخال رقم هاتفك أولاً لتتمكن من إتمام طلبك.'
                  : 'Please verify your email address and provide your phone number before placing an order.'}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 font-semibold animate-in fade-in">
              {errorMsg}
            </div>
          )}

          {infoMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 font-semibold animate-in fade-in">
              {infoMsg}
            </div>
          )}

          {/* STEP 1: Enter Email + Required Phone Number */}
          {step === 'input' && (
            <div className="space-y-4 text-xs">
              {configInfo && (!configInfo.emailConfigured || !configInfo.domainVerified || configInfo.isTestSenderOnly) && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      {isArabic
                        ? 'خدمة إرسال البريد الإلكتروني غير مُعدّة بعد'
                        : 'Email delivery is not configured yet'}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-900">
                    {configInfo.isTestSenderOnly
                      ? isArabic
                        ? 'مرسل Resend التجريبي لا يرسل إلى بريد العملاء بعد. يمكنك المتابعة فوراً عبر حساب Google أدناه دون فقدان طلبك.'
                        : 'Email delivery is not configured yet for general customers (test sender only). You can verify instantly for free with Google Sign-In below without losing your order.'
                      : isArabic
                        ? 'لم يكتمل توثيق نطاق الإرسال أو ضبط البريد على الخادم بعد. يمكنك التوثيق الفوري مجاناً عبر حساب Google أدناه دون فقدان طلبك.'
                        : 'Email delivery is not configured yet (sender domain not verified or SMTP not set). You can verify instantly for free with Google Sign-In below without losing your order.'}
                  </p>
                </div>
              )}

              <form onSubmit={handleStartEmailVerification} className="space-y-3">
                <div>
                  <label className="block font-bold text-[#0F172A] mb-1.5 text-xs">
                    {isArabic ? 'البريد الإلكتروني (مطلوب للتوثيق):' : 'Email Address (Required for verification):'}
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      autoFocus
                      dir="ltr"
                      placeholder="name@example.com"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      className="w-full h-11 ps-9 pe-3 bg-[#FAF8F5] border border-[#CBD5E1] rounded-xl text-xs text-[#0F172A] focus:outline-none focus:border-[#991B1B]"
                    />
                    <Mail className="w-4 h-4 text-slate-400 absolute start-3 top-3.5" />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-[#0F172A] mb-1.5 text-xs">
                    {isArabic ? 'رقم الهاتف المتحرك (مطلوب):' : 'Mobile Phone Number (Required):'}
                  </label>
                  <div className="flex items-center border border-[#CBD5E1] rounded-xl overflow-hidden focus-within:border-[#991B1B] bg-[#FAF8F5] transition-all">
                    <div className="flex items-center gap-1.5 px-3 py-2.5 bg-slate-100 border-e border-[#CBD5E1] text-[#0F172A] font-metric font-bold text-xs select-none">
                      <span>🇦🇪</span>
                      <span>+971</span>
                    </div>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      placeholder="50 123 4567"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="flex-1 px-3 py-2.5 bg-transparent text-sm font-metric text-[#0F172A] focus:outline-none placeholder:text-slate-400"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    {isArabic
                      ? 'يُستخدم رقم هاتفك فقط للتواصل معك بخصوص طلبك عند الحاجة. يتم توثيق حسابك عبر البريد الإلكتروني.'
                      : 'Your phone number is used only to contact you about your order. Account verification is completed via email.'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#991B1B] to-[#B45309] hover:from-[#7F1D1D] hover:to-[#92400E] text-white font-headline font-bold text-xs flex items-center justify-center gap-2 shadow-md active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      <span>
                        {isArabic
                          ? 'إرسال رمز التحقق والرابط السريع'
                          : 'Send 6-Digit Code & Magic Link'}
                      </span>
                    </>
                  )}
                </button>
              </form>

              <div className="flex items-center gap-3 my-1">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-[11px] text-slate-400 font-bold">
                  {isArabic ? 'أو الدخول المجاني ببريد Google الموثّق' : 'OR Free Verified Google Sign-In'}
                </span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-headline font-bold text-xs flex items-center justify-center gap-2.5 shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>{isArabic ? 'المتابعة عبر حساب Google' : 'Continue with Google'}</span>
              </button>
            </div>
          )}

          {/* STEP 2: Enter 6-Digit Email Code (or click Magic Link in inbox) */}
          {step === 'email_code' && (
            <form onSubmit={handleConfirmEmailCode} className="space-y-4 text-xs">
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-center space-y-1.5">
                <span className="text-slate-600 block">
                  {isArabic
                    ? 'أرسلنا رمزاً من 6 أرقام ورابط توثيق فوري إلى:'
                    : 'We sent a 6-digit code and a one-click magic link to:'}
                </span>
                <strong className="font-metric text-sm text-slate-900 block" dir="ltr">
                  {verifiedEmailAddress || emailInput}
                </strong>
                <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                  <Clock className="w-3 h-3" />
                  <span>
                    {expiresAtIso
                      ? isArabic
                        ? 'صالح لمدة 10 دقائق • استخدام واحد فقط'
                        : 'Valid for 10 minutes • Single use only'
                      : isArabic
                        ? 'صالح 10 دقائق (استخدام واحد)'
                        : 'Valid 10 minutes (single use)'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#0F172A] mb-1.5 text-center">
                  {isArabic
                    ? 'أدخل الرمز هنا (أو اضغط الرابط داخل رسالتك):'
                    : 'Enter the 6-digit code (or click the link in your email):'}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  autoFocus
                  dir="ltr"
                  placeholder="123456"
                  value={emailOtpCode}
                  onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full h-12 text-center font-metric text-xl tracking-[0.4em] font-bold bg-[#FAF8F5] border-2 border-slate-300 rounded-xl focus:border-[#991B1B] focus:outline-none text-[#0F172A]"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStep('input');
                    setErrorMsg(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-[#CBD5E1] text-[#64748B] font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  {isArabic ? 'تغيير البريد' : 'Change Email'}
                </button>
                <button
                  type="submit"
                  disabled={isLoading || emailOtpCode.length !== 6}
                  className="flex-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-headline font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{isArabic ? 'تأكيد الرمز' : 'Verify Code'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: Complete Profile after Verified Email */}
          {step === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-950 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold flex items-center gap-1.5 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {isArabic ? 'تم توثيق البريد الإلكتروني ✓' : 'Email Verified ✓'}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-800 font-metric" dir="ltr">
                  {verifiedEmailAddress}
                </p>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  {isArabic ? 'الاسم الكريم (مطلوب):' : 'Full Name (Required):'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    maxLength={120}
                    placeholder={isArabic ? 'مثال: سارة النعيمي أو خالد الظاهري' : 'e.g. Sara Al Nuaimi'}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-11 ps-9 pe-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-xl text-xs text-[#1C1917] focus:outline-none focus:border-orange-500"
                  />
                  <User className="w-4 h-4 text-stone-400 absolute start-3 top-3.5" />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">
                  {isArabic ? 'رقم الهاتف المتحرك للتواصل بخصوص الطلب (مطلوب):' : 'Mobile Phone Number for Order Contact (Required):'}
                </label>
                <div className="relative">
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    placeholder="+971 50 123 4567"
                    value={normalizedPhone || phoneNumber}
                    onChange={(e) => {
                      setNormalizedPhone('');
                      setPhoneNumber(e.target.value);
                    }}
                    className="w-full h-11 ps-9 pe-3 bg-[#FAF7F2] border border-[#EAE4DC] rounded-xl text-xs font-metric text-[#1C1917] focus:outline-none focus:border-orange-500"
                  />
                  <Phone className="w-4 h-4 text-stone-400 absolute start-3 top-3.5" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 hover:from-amber-600 hover:via-orange-600 hover:to-rose-700 text-white font-headline font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20 active:scale-95 transition-all cursor-pointer"
              >
                {isLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-amber-100" />
                    <span>{isArabic ? 'حفظ والمتابعة للطلب' : 'Save & Continue'}</span>
                  </>
                )}
              </button>
            </form>
          )}

          {/* STEP 4: Welcome Confirmation */}
          {step === 'welcome' && (
            <div className="py-4 text-center space-y-3 animate-in zoom-in-95">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-md">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <h4 className="font-headline font-black text-xl text-[#0F172A]">
                {isArabic ? `تم التوثيق! أهلاً بك، ${fullName}` : `Verified! Welcome, ${fullName}`}
              </h4>
              <p className="text-xs text-slate-600">
                {isArabic
                  ? 'تم توثيق بريدك الإلكتروني وحفظ بيانات التواصل الخاصة بك. يمكنك الآن إتمام طلباتك بسهولة.'
                  : 'Your email is verified and your contact details are saved. You can now place orders.'}
              </p>
            </div>
          )}
        </div>

        {/* Footer Guarantee */}
        <div className="px-6 py-3 bg-[#FAF8F5] border-t border-[#EAE4DC] flex items-center justify-between text-[11px] text-[#64748B]">
          <span className="flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-600" />
            {isArabic ? 'حد أقصى 5 محاولات/ساعة • رمز لمرة واحدة' : 'Max 5 attempts/hr • Single-use code'}
          </span>
          <span className="font-semibold text-amber-800">Flaster UAE</span>
        </div>
      </div>
    </div>
  );
};
