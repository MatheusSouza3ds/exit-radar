// /api/checkout — HOOK ONLY. No fake checkout.
// When Matheus opens Stripe/Asaas: create checkout session here (signed-in user,
// plan trader|hunter), and a webhook handler that sets profiles.plan +
// plan_expires_at + stripe_customer_id. Until then this returns 501 honestly
// and the UI keeps sending people to the waitlist.
export default async function handler(req, res) {
  return res.status(501).json({
    error: 'Checkout not open yet — join the waitlist.',
    waitlist: '/#waitlist',
  });
}
