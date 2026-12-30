import type {
  RazorpayOrderCreateResponse,
  RazorpaySubscriptionCreateResponse,
} from '../types/v2BuildB.ts';

const RAZORPAY_CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

export interface RazorpaySuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export type RazorpayCheckoutOutcome =
  | {outcome: 'success'; response: RazorpaySuccessPayload}
  | {outcome: 'cancelled'}
  | {outcome: 'failed'; reason: string};

export interface RazorpaySubscriptionSuccessPayload {
  razorpay_subscription_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export type RazorpaySubscriptionCheckoutOutcome =
  | {outcome: 'success'; response: RazorpaySubscriptionSuccessPayload}
  | {outcome: 'cancelled'}
  | {outcome: 'failed'; reason: string};

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (payload: unknown) => void) => void;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): RazorpayInstance;
}

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let scriptLoadPromise: Promise<void> | null = null;

/**
 * Loads Razorpay Checkout JS lazily on demand (never loaded on page startup).
 */
export function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Checkout is only available in a browser.'));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }
  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${RAZORPAY_CHECKOUT_SRC}"]`
    );
    if (existing) {
      if (window.Razorpay) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), {once: true});
      existing.addEventListener(
        'error',
        () => {
          scriptLoadPromise = null;
          reject(new Error('Could not load Razorpay checkout. Please check your connection.'));
        },
        {once: true}
      );
      return;
    }

    const script = document.createElement('script');
    script.src = RAZORPAY_CHECKOUT_SRC;
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new Error('Razorpay checkout failed to initialize.'));
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Could not load Razorpay checkout. Please check your connection.'));
    };
    document.head.appendChild(script);
  });
  return scriptLoadPromise;
}

/**
 * Opens Razorpay Checkout modal for a one-time order with Divyantar saffron-gold theme (#F2A93B).
 * Resolves cleanly on success, modal cancel/dismiss, or payment failure.
 */
export async function openRazorpayCheckout(
  order: RazorpayOrderCreateResponse
): Promise<RazorpayCheckoutOutcome> {
  await loadRazorpayCheckoutScript();
  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    return {outcome: 'failed', reason: 'Payment checkout unavailable right now.'};
  }

  return await new Promise<RazorpayCheckoutOutcome>((resolve) => {
    let settled = false;
    const finish = (result: RazorpayCheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const rzp = new RazorpayCtor({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      order_id: order.orderId,
      prefill: {
        contact: order.prefill?.contact || '',
      },
      theme: {
        color: '#F2A93B',
      },
      handler: (response: unknown) => {
        const resObj = (response && typeof response === 'object' ? response : {}) as Record<
          string,
          unknown
        >;
        const razorpay_order_id =
          typeof resObj.razorpay_order_id === 'string' ? resObj.razorpay_order_id : order.orderId;
        const razorpay_payment_id =
          typeof resObj.razorpay_payment_id === 'string' ? resObj.razorpay_payment_id : '';
        const razorpay_signature =
          typeof resObj.razorpay_signature === 'string' ? resObj.razorpay_signature : '';
        if (!razorpay_payment_id || !razorpay_signature) {
          finish({outcome: 'failed', reason: 'Incomplete payment confirmation.'});
          return;
        }
        finish({
          outcome: 'success',
          response: {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
          },
        });
      },
      modal: {
        ondismiss: () => {
          finish({outcome: 'cancelled'});
        },
      },
    });

    rzp.on('payment.failed', (failurePayload: unknown) => {
      const obj = (failurePayload && typeof failurePayload === 'object'
        ? failurePayload
        : {}) as {error?: {description?: string; reason?: string}};
      const reason =
        obj.error?.description || obj.error?.reason || 'Payment failed, try another method';
      finish({outcome: 'failed', reason});
    });

    rzp.open();
  });
}

/**
 * Opens Razorpay Checkout in Subscription mode (`subscription_id`), enabling UPI Autopay
 * and card e-mandate recurring billing anchored to the user's purchase date.
 */
export async function openRazorpaySubscriptionCheckout(
  sub: RazorpaySubscriptionCreateResponse
): Promise<RazorpaySubscriptionCheckoutOutcome> {
  await loadRazorpayCheckoutScript();
  const RazorpayCtor = window.Razorpay;
  if (!RazorpayCtor) {
    return {outcome: 'failed', reason: 'Subscription checkout unavailable right now.'};
  }

  return await new Promise<RazorpaySubscriptionCheckoutOutcome>((resolve) => {
    let settled = false;
    const finish = (result: RazorpaySubscriptionCheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const rzp = new RazorpayCtor({
      key: sub.keyId,
      subscription_id: sub.subscriptionId,
      name: sub.name,
      description: sub.description,
      recurring: true,
      prefill: {
        contact: sub.prefill?.contact || '',
      },
      theme: {
        color: '#F2A93B',
      },
      handler: (response: unknown) => {
        const resObj = (response && typeof response === 'object' ? response : {}) as Record<
          string,
          unknown
        >;
        const razorpay_subscription_id =
          typeof resObj.razorpay_subscription_id === 'string'
            ? resObj.razorpay_subscription_id
            : sub.subscriptionId;
        const razorpay_payment_id =
          typeof resObj.razorpay_payment_id === 'string' ? resObj.razorpay_payment_id : '';
        const razorpay_signature =
          typeof resObj.razorpay_signature === 'string' ? resObj.razorpay_signature : '';
        if (!razorpay_payment_id || !razorpay_signature) {
          finish({outcome: 'failed', reason: 'Incomplete subscription confirmation.'});
          return;
        }
        finish({
          outcome: 'success',
          response: {
            razorpay_subscription_id,
            razorpay_payment_id,
            razorpay_signature,
          },
        });
      },
      modal: {
        ondismiss: () => {
          finish({outcome: 'cancelled'});
        },
      },
    });

    rzp.on('payment.failed', (failurePayload: unknown) => {
      const obj = (failurePayload && typeof failurePayload === 'object'
        ? failurePayload
        : {}) as {error?: {description?: string; reason?: string}};
      const reason =
        obj.error?.description || obj.error?.reason || 'Mandate setup failed, try another method';
      finish({outcome: 'failed', reason});
    });

    rzp.open();
  });
}
