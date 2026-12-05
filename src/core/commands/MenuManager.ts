import type { CommandCategory } from './CommandRegistry';

export type MenuItemNode =
  | { type: 'separator'; id: string }
  | { type: 'command'; id: string; commandId: string; label?: string; checked?: () => boolean }
  | {
      type: 'submenu';
      id: string;
      label: string;
      items: MenuItemNode[];
    }
  | {
      type: 'action';
      id: string;
      label: string;
      shortcut?: string;
      disabled?: boolean;
      onSelect: () => void;
    };

export interface TopMenuSpec {
  id: CommandCategory;
  label: string;
  items: MenuItemNode[];
}
