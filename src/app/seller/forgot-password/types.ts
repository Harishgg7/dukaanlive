export type ForgotPasswordState =
  | { status: "sent"; email: string }
  | { status: "error"; message: string }
  | null;
