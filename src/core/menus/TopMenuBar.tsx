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
      className={`min-w-[296px] rounded-[6px] border border-[#3C3C3C] bg-[#252526] py-1 text-[12.5px] text-[#CCCCCC] shadow-[0_12px_32px_rgba(0,0,0,0.65)] outline-none ${
        isSubmenu ? 'absolute top-[-4px] left-[calc(100%-4px)] z-[60]' : 'absolute top-full left-0 z-50 mt-0.5'
      }`}
    >
      {items.map((node, idx) => {
        if (node.type === 'separator') {
          return <div key={node.id} role="separator" className="my-1 border-t border-[#3B3B3B]" />;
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
              className={`relative mx-1 flex cursor-pointer items-center justify-between rounded-[4px] px-2 py-1 ${
                focusedIndex === idx || openSub
                  ? 'bg-[#04395E] text-white'
                  : 'text-[#CCCCCC] hover:bg-[#04395E] hover:text-white'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="inline-block w-3.5 shrink-0" />
                <span>{node.label}</span>
              </div>
              <ChevronRight className="h-3.5 w-3.5 opacity-80" />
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
              className={`mx-1 flex w-[calc(100%-8px)] items-center justify-between rounded-[4px] px-2 py-1 text-left ${
                disabled
                  ? 'cursor-default text-[#6B7280]'
                  : focusedIndex === idx
                  ? 'bg-[#04395E] text-white'
                  : 'text-[#CCCCCC] hover:bg-[#04395E] hover:text-white'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="inline-block w-3.5 shrink-0" />
                <span className="truncate">{node.label}</span>
              </div>
              {node.shortcut && (
                <span className="ml-6 shrink-0 font-mono text-[11px] text-[#9CA3AF]">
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
            className={`mx-1 flex w-[calc(100%-8px)] items-center justify-between rounded-[4px] px-2 py-1 text-left ${
              !enabled
                ? 'cursor-default text-[#6B7280]'
                : focusedIndex === idx
                ? 'bg-[#04395E] text-white'
                : 'text-[#CCCCCC] hover:bg-[#04395E] hover:text-white'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="flex w-3.5 shrink-0 items-center justify-center">
                {isChecked && <Check className="h-3.5 w-3.5 text-[#CCCCCC]" />}
              </span>
              <span className="truncate">{displayTitle}</span>
            </div>
            {shortcut && (
              <span
                className={`ml-6 shrink-0 font-mono text-[11px] ${
                  enabled ? 'text-[#9CA3AF]' : 'text-[#525866]'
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
      aria-label="IDE Menu Bar"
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
              className={`rounded px-1.5 py-0.5 text-[11.5px] transition-colors ${
                isOpen
                  ? 'bg-[#2A2D34] text-white'
                  : 'text-[#CCCCCC] hover:bg-[#2A2D34] hover:text-[#E4E4E7]'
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
