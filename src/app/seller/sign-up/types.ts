export type SignUpFieldErrors = {
  email?: string;
  password?: string;
  confirmPassword?: string;
};

export type SignUpState =
  | { status: "verify-email"; email: string }
  | { status: "error"; message: string; fieldErrors?: SignUpFieldErrors }
  | null;
