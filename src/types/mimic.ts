export type ModalKind = 'auth' | 'pay' | 'cabinet' | null;
export type AuthMode = 'login' | 'register';

export interface BoundDevice {
  hwid: string;
  hostname: string;
  boundAt: number | null;
  lastSeenAt: number | null;
}

export interface MimicPlan {
  active: boolean;
  isTrial: boolean;
  until: number | null;
}

export interface MimicUser {
  id: string;
  login: string;
  name: string;
  email: string | null;
  avatar: string | null;
  via: 'password' | 'google';
  key: string | null;
  createdAt: number;
  trialUsed: boolean;
  boundDevice: BoundDevice | null;
  plan: MimicPlan;
}

export interface HealthInfo {
  ok: boolean;
  google: boolean;
  yookassa: boolean;
  payments: 'live' | 'off';
  trialDays: number;
}

export interface PaymentRecord {
  id: string;
  status: string;
  method: 'sbp' | 'card';
  confirmation?: {
    type?: string;
    data?: string | null;
    url?: string | null;
  };
}
