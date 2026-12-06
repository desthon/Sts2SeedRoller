import { useState, type ReactNode } from 'react';

interface GroupCardProps {
  title: string;
  subtitle?: string;
  /** 该组已选条件数，> 0 时显示角标 */
  badge?: number;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** 可折叠分组卡片，左侧配置面板用 */
export function GroupCard({ title, subtitle, badge, defaultOpen = true, children }: GroupCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className={`group-card ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="group-card__head"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <span className={`group-card__chevron ${open ? 'is-open' : ''}`} aria-hidden="true">
          ▸
        </span>
        <span className="group-card__title">{title}</span>
        {badge !== undefined && badge > 0 && <span className="group-card__badge">{badge}</span>}
        {subtitle && <span className="group-card__subtitle">{subtitle}</span>}
      </button>
      {open && <div className="group-card__body">{children}</div>}
    </section>
  );
}
