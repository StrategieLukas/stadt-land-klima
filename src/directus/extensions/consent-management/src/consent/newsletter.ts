export type NewsletterAction = "subscribe" | "resend" | "unsubscribe";
export type NewsletterStatus = {
  state: "not_subscribed" | "pending" | "subscribed" | "unsubscribed" | "blocked";
  canRequest: boolean;
  confirmationRequested?: boolean;
};
