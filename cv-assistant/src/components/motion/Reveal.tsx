import type { ReactNode } from "react";

/* Content is drawn at once. These wrappers used to fade panels in while scrolling, which left blank areas where work should be. */
type Props = { children: ReactNode; className?: string; delay?: number; delayChildren?: number; stagger?: number };
const Plain = ({ children, className }: Props) => <div className={className}>{children}</div>;

export { Plain as Reveal, Plain as StaggerGroup, Plain as StaggerItem };
