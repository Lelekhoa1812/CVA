import * as React from "react";
import { cn } from "@/lib/utils";

export const controlClassName =
  "rounded-xl border border-[hsl(var(--field-border))] bg-[hsl(var(--field))] text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input({ className, type = "text", ...props }, ref) {
  return <input ref={ref} type={type} className={cn("flex h-11 w-full px-4", controlClassName, className)} {...props} />;
});
