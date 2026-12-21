import { useLayoutEffect, useRef, type HTMLAttributes } from "react";

type Props = HTMLAttributes<HTMLElement> & { as?: "div" | "aside" | "section" };

// Preserve the existing overlay and closing rules, including nested forms.
export function DialogSurface({ as: Tag = "div", children, ...props }: Props) {
  const surface = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const box = surface.current!;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (!box.contains(opener)) box.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return <Tag {...props} ref={node => { surface.current = node; }} role="dialog" aria-modal="true" tabIndex={-1}
    onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      const box = event.currentTarget;
      if ((event.target as HTMLElement).closest('[role="dialog"]') !== box) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        const close = box.querySelector<HTMLButtonElement>(".drawerClose, .groupBackButton, button[aria-label^='Закрити']");
        close?.click();
      } else if (event.key === "Tab") {
        const items = Array.from(box.querySelectorAll<HTMLElement>(
          "button, input, select, textarea, a[href], summary, [tabindex]"
        )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length);
        const first = items[0], last = items.at(-1);
        if (!first || (event.shiftKey ? document.activeElement === first || box === document.activeElement : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    }}>{children}</Tag>;
}
