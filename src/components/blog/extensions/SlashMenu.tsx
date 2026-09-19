"use client";

// Menú flotante del comando `/` (10-09). Lista sencilla con teclado ↑/↓/Enter;
// la posición la gestiona @tiptap/suggestion (`props.mount`) anclada al cursor.

import { forwardRef, useCallback, useImperativeHandle, useState } from "react";
import type { LucideIcon } from "lucide-react";

export interface SlashItem {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  keywords?: string[];
}

export interface SlashMenuProps {
  items: SlashItem[];
  command: (item: SlashItem) => void;
}

export interface SlashMenuHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

function scrollIntoView(el: HTMLElement | null) {
  el?.scrollIntoView({ block: "nearest" });
}

export const SlashMenu = forwardRef<SlashMenuHandle, SlashMenuProps>(function SlashMenu({ items, command }, ref) {
  const [selected, setSelected] = useState(0);
  const count = items.length;

  // Cada vez que cambia la lista (el usuario sigue escribiendo) volvemos al primero.
  // `key` derivada: el índice se acota en render en vez de resetearse en un efecto.
  const index = count === 0 ? 0 : Math.min(selected, count - 1);

  const select = useCallback(
    (i: number) => {
      const item = items[i];
      if (item) command(item);
    },
    [items, command],
  );

  useImperativeHandle(
    ref,
    () => ({
      onKeyDown: (event: KeyboardEvent) => {
        if (count === 0) return false;
        if (event.key === "ArrowUp") {
          setSelected((index + count - 1) % count);
          return true;
        }
        if (event.key === "ArrowDown") {
          setSelected((index + 1) % count);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          select(index);
          return true;
        }
        return false;
      },
    }),
    [count, index, select],
  );

  if (count === 0) {
    return (
      <div className="qa-slash-menu">
        <div className="qa-slash-empty">Sin resultados</div>
      </div>
    );
  }

  return (
    <div className="qa-slash-menu" role="listbox">
      {items.map((item, i) => {
        const Icon = item.icon;
        return (
          <button
            type="button"
            key={item.id}
            role="option"
            aria-selected={i === index}
            ref={i === index ? scrollIntoView : undefined}
            className="qa-slash-item"
            data-active={i === index ? "true" : undefined}
            onMouseEnter={() => setSelected(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => select(i)}
          >
            <span className="qa-slash-icon">
              <Icon size={15} />
            </span>
            <span className="qa-slash-text">
              <span className="qa-slash-title">{item.title}</span>
              <span className="qa-slash-desc">{item.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
});
