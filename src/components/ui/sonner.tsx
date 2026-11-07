import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/*
 * Sonner's own stylesheet is unlayered, so Tailwind utilities (in @layer) lose
 * to it: the colours go through Sonner's variables and the font is inherited;
 * the buttons need the important marker.
 */
const style = {
  "--normal-bg": "var(--card)",
  "--normal-text": "var(--foreground)",
  "--normal-border": "var(--border)",
  "--border-radius": "12px",
  fontFamily: "inherit",
} as CSSProperties;

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      style={style}
      toastOptions={{
        classNames: {
          toast: "group toast shadow-lg!",
          description: "text-muted-foreground!",
          actionButton: "bg-primary! font-semibold! text-primary-foreground!",
          cancelButton: "bg-muted! text-muted-foreground!",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
