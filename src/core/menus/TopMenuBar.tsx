import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import type { CommandRegistry } from '../commands/CommandRegistry';
import type { CommandExecutor } from '../commands/CommandExecutor';
import type { CommandExecutionContext } from '../commands/CommandContext';
import type { MenuItemNode, TopMenuSpec } from '../commands/MenuManager';

interface TopMenuBarProps {
  menus: TopMenuSpec[];
  registry: CommandRegistry;
  executor: CommandExecutor;
  getContext: () => CommandExecutionContext;
}

interface MenuDropdownProps {
  items: MenuItemNode[];
  registry: CommandRegistry;
  executor: CommandExecutor;
  ctx: CommandExecutionContext;
  onCloseAll: () => void;
  isSubmenu?: boolean;
}

const MenuDropdown: React.FC<MenuDropdownProps> = ({
  items,
  registry,
  executor,
  ctx,
  onCloseAll,
  isSubmenu = false,
}) => {
  const [hoveredSubmenuId, setHoveredSubmenuId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const listRef = useRef<HTMLDivElement>(null);

  const selectableIndices = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => {
      if (item.type === 'separator') return false;
      if (item.type === 'command') {
        const enabled = executor.isEnabled(item.commandId, ctx);
        return enabled && executor.isVisible(item.commandId, ctx);
      }
      if (item.type === 'action') return !item.disabled;
      return true;
    })
    .map(({ idx }) => idx);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (selectableIndices.length === 0) return;
      const curPos = selectableIndices.indexOf(focusedIndex);
      const nextIdx = selectableIndices[(curPos + 1) % selectableIndices.length];
      setFocusedIndex(nextIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (selectableIndices.length === 0) return;
      const curPos = selectableIndices.indexOf(focusedIndex);
      const prevIdx =
        curPos <= 0
          ? selectableIndices[selectableIndices.length - 1]
          : selectableIndices[curPos - 1];
      setFocusedIndex(prevIdx);
    } else if (e.key === 'ArrowRight') {
      const activeItem = items[focusedIndex];
      if (activeItem?.type === 'submenu') {
        e.preventDefault();
        e.stopPropagation();
        setHoveredSubmenuId(activeItem.id);
      }
    } else if (e.key === 'ArrowLeft' && isSubmenu) {
      e.preventDefault();
      e.stopPropagation();
      setHoveredSubmenuId(null);
    } else if (e.key === 'Enter') {
      const activeItem = items[focusedIndex];
      if (!activeItem || activeItem.type === 'separator') return;
      e.preventDefault();
      e.stopPropagation();
      if (activeItem.type === 'submenu') {
        setHoveredSubmenuId(activeItem.id);
      } else if (activeItem.type === 'action' && !activeItem.disabled) {
        activeItem.onSelect();
        onCloseAll();
      } else if (activeItem.type === 'command' && executor.isEnabled(activeItem.commandId, ctx)) {
        void executor.execute(activeItem.commandId, ctx);
        onCloseAll();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCloseAll();
    }
  };

  return (
    <div
      ref={listRef}
      role="menu"
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className={`lg-glass-3 lg-overlay-enter min-w-[296px] rounded-[16px] p-1.5 text-[13px] font-medium text-[var(--text-1)] outline-none ${
        isSubmenu ? 'absolute top-[-4px] left-[calc(100%-4px)] z-[60]' : 'absolute top-full left-0 z-50 mt-1.5'
      }`}
    >
      {items.map((node, idx) => {
        if (node.type === 'separator') {
          return <div key={node.id} role="separator" className="my-1 border-t border-[var(--glass-border-subtle)]" />;
        }

        if (node.type === 'submenu') {
          const openSub = hoveredSubmenuId === node.id;
          return (
            <div
              key={node.id}
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={openSub}
              onMouseEnter={() => {
                setHoveredSubmenuId(node.id);
                setFocusedIndex(idx);
              }}
              onClick={(e) => {
                e.stopPropagation();
                setHoveredSubmenuId((prev) => (prev === node.id ? null : node.id));
              }}
              className={`relative flex cursor-pointer items-center justify-between rounded-full px-3 py-1.5 transition-colors ${
                focusedIndex === idx || openSub
                  ? 'bg-[var(--surface-hover)] text-[var(--text-1)]'
                  : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-block w-3.5 shrink-0" />
                <span>{node.label}</span>
              </div>
              <ChevronRight className="h-3.5 w-3.5 text-[var(--text-2)]" />
              {openSub && (
                <MenuDropdown
                  items={node.items}
                  registry={registry}
                  executor={executor}
                  ctx={ctx}
                  onCloseAll={onCloseAll}
                  isSubmenu
                />
              )}
            </div>
          );
        }

        if (node.type === 'action') {
          const disabled = Boolean(node.disabled);
          return (
            <button
              key={node.id}
              type="button"
              role="menuitem"
              disabled={disabled}
              onMouseEnter={() => {
                setHoveredSubmenuId(null);
                setFocusedIndex(idx);
              }}
              onClick={() => {
                if (disabled) return;
                node.onSelect();
                onCloseAll();
              }}
              className={`flex w-full items-center justify-between rounded-full px-3 py-1.5 text-left transition-colors ${
                disabled
                  ? 'cursor-default text-[var(--text-3)] opacity-60'
                  : focusedIndex === idx
                    ? 'bg-[var(--surface-hover)] text-[var(--text-1)]'
                    : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-block w-3.5 shrink-0" />
                <span className="truncate">{node.label}</span>
              </div>
              {node.shortcut && (
                <span className="ml-6 shrink-0 font-mono text-[11px] text-[var(--text-2)]">
                  {node.shortcut}
                </span>
              )}
            </button>
          );
        }

        const def = registry.get(node.commandId);
        if (!def || !executor.isVisible(node.commandId, ctx)) {
          return null;
        }
        const enabled = executor.isEnabled(node.commandId, ctx);
        const shortcut = registry.getDisplayShortcut(node.commandId);
        const isChecked = Boolean(node.checked?.());
        const displayTitle = node.label ?? (def.getTitle ? def.getTitle() : def.title);

        return (
          <button
            key={node.id}
            type="button"
            role="menuitem"
            aria-disabled={!enabled}
            disabled={!enabled}
            title={def.description ?? displayTitle}
            data-command-id={def.id}
            onMouseEnter={() => {
              setHoveredSubmenuId(null);
              setFocusedIndex(idx);
            }}
            onClick={() => {
              if (!enabled) return;
              void executor.execute(node.commandId, ctx);
              onCloseAll();
            }}
            className={`flex w-full items-center justify-between rounded-full px-3 py-1.5 text-left transition-colors ${
              !enabled
                ? 'cursor-default text-[var(--text-3)] opacity-60'
                : focusedIndex === idx
                  ? 'bg-[var(--surface-hover)] text-[var(--text-1)]'
                  : 'text-[var(--text-1)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex w-3.5 shrink-0 items-center justify-center">
                {isChecked && <Check className="h-3.5 w-3.5 text-[var(--lime)]" />}
              </span>
              <span className="truncate">{displayTitle}</span>
            </div>
            {shortcut && (
              <span
                className={`ml-6 shrink-0 font-mono text-[11px] ${
                  enabled ? 'text-[var(--text-2)]' : 'text-[var(--text-3)]'
                }`}
              >
                {shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  menus,
  registry,
  executor,
  getContext,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return registry.subscribe(() => setTick((t) => t + 1));
  }, [registry]);

  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuId(null);
      } else if (e.key === 'ArrowRight') {
        const idx = menus.findIndex((m) => m.id === openMenuId);
        if (idx >= 0) setOpenMenuId(menus[(idx + 1) % menus.length].id);
      } else if (e.key === 'ArrowLeft') {
        const idx = menus.findIndex((m) => m.id === openMenuId);
        if (idx >= 0) setOpenMenuId(menus[(idx - 1 + menus.length) % menus.length].id);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId, menus]);

  const ctx = getContext();

  return (
    <nav
      ref={barRef}
      aria-label="IDE menu bar"
      data-focus-zone="menu"
      className="flex items-center gap-0.5"
    >
      {menus.map((menu) => {
        const isOpen = openMenuId === menu.id;
        return (
          <div key={menu.id} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              onClick={() => setOpenMenuId((prev) => (prev === menu.id ? null : menu.id))}
              onMouseEnter={() => {
                if (openMenuId !== null) setOpenMenuId(menu.id);
              }}
              className={`rounded-full px-2.5 py-1 text-[13px] font-medium transition-colors ${
                isOpen
                  ? 'bg-[var(--surface-hover)] text-[var(--text-1)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-1)]'
              }`}
            >
              {menu.label}
            </button>
            {isOpen && (
              <MenuDropdown
                items={menu.items}
                registry={registry}
                executor={executor}
                ctx={ctx}
                onCloseAll={() => setOpenMenuId(null)}
              />
            )}
          </div>
        );
      })}
    </nav>
  );
};
