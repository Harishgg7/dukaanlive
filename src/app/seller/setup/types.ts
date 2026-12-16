export type SetupFieldErrors = {
  name?: string;
  slug?: string;
  phone?: string;
  upiId?: string;
  orderHours?: string;
};

export type SetupState =
  | { status: "error"; message: string; fieldErrors?: SetupFieldErrors }
  | null;
