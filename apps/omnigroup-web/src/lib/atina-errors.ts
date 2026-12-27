import { BUYER_CLIENT_ERROR_MESSAGES } from './b2b-buyer';

/** Map internal BFF / Atina error codes to user-facing English copy. */
export function describeAtinaError(code: string | undefined): string {
  if (!code) return 'Something went wrong. Please try again.';
  const map: Record<string, string> = {
    unauthorized: 'Please sign in to use this feature.',
    no_access_token: 'Your session has expired — please sign out and sign in again.',
    no_session: 'You are not signed in.',
    demo_session: 'This feature is not available in demo mode.',
    invalid_credentials: 'Wrong email or password.',
    atina_unreachable: 'The service is temporarily unavailable. Please try again in a moment.',
    session_failed: 'Could not start the session. Please try again shortly.',
    chat_failed: 'The assistant is temporarily unavailable. Please try again shortly.',
    checkout_failed: 'We couldn’t create the payment instructions. Please try again.',
    fulfillment_failed: 'Delivery could not be completed. Our team has been notified — please contact support if this persists.',
    load_failed: 'We couldn’t load your deliveries right now. Please try again.',
    login_failed: 'Sign-in failed. Please try again.',
    register_failed: 'Registration failed. Please try again.',
    email_already_registered: 'This email is already registered.',
    plan_required: 'This feature requires a higher plan.',
    invalid_billing_details: 'Check your company billing details and try again.',
    paypal_buyer_country_not_allowed:
      'PayPal is for companies outside Serbia. Companies registered in Serbia pay by bank transfer.',
    paypal_instrument_declined:
      'PayPal declined this card or funding source. Start the PayPal checkout again and choose another one.',
    paypal_unavailable: 'PayPal is not responding right now. Please try again in a moment or pay by bank transfer.',
    paypal_order_failed: 'PayPal checkout is unavailable right now. Try again or pay by bank transfer.',
    paypal_subscription_failed:
      'PayPal automatic renewal is unavailable right now. Pay this period with PayPal or by bank transfer instead.',
    paypal_subscriptions_disabled:
      'Automatic renewal is switched off right now. Pay this period with PayPal or by bank transfer instead.',
    subscription_already_active:
      'You already have this subscription. Cancel it in Billing before starting another one.',
    ...BUYER_CLIENT_ERROR_MESSAGES,
  };
  if (map[code]) return map[code];
  if (code.startsWith('http_')) return 'The service didn’t respond. Please try again in a moment.';
  if (code.includes('_failed')) return 'Something went wrong. Please try again.';
  // Never surface a raw internal code to the client.
  return 'Something went wrong. Please try again.';
}
