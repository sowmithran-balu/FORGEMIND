import type { TopMenuSpec, MenuItemNode } from '../commands/MenuManager';

export interface GoMenuDeps {
  openTabs: Array<{ path: string; name: string; active: boolean }>;
  groupCount: number;
  activeGroupIndex: number;
  onSelectOpenTab: (path: string) => void;
}

export function buildGoMenu(deps?: GoMenuDeps): TopMenuSpec {
  const openTabs = deps?.openTabs ?? [];
  const groupCount = deps?.groupCount ?? 1;
  const activeGroupIndex = deps?.activeGroupIndex ?? 0;

  const openEditorItems: MenuItemNode[] =
    openTabs.length > 0
      ? [
          { type: 'separator', id: 'go.switchEditor.tabsSep' },
          ...openTabs.map((t) => ({
            type: 'action' as const,
            id: `go.openTab.${t.path}`,
            label: t.active ? `● ${t.name}` : t.name,
            onSelect: () => deps?.onSelectOpenTab(t.path),
          })),
        ]
      : [];

  return {
    id: 'Go',
    label: 'Go',
    items: [
      { type: 'command', id: 'go.back', commandId: 'go.back' },
      { type: 'command', id: 'go.forward', commandId: 'go.forward' },
      { type: 'command', id: 'go.lastEditLocation', commandId: 'go.lastEditLocation' },
      { type: 'separator', id: 'go.sep1' },
      {
        type: 'submenu',
        id: 'go.switchEditor',
        label: 'Switch Editor',
        items: [
          { type: 'command', id: 'go.nextEditor', commandId: 'go.nextEditor' },
          { type: 'command', id: 'go.previousEditor', commandId: 'go.previousEditor' },
          { type: 'separator', id: 'go.switchEditor.sep1' },
          { type: 'command', id: 'go.nextUsedEditor', commandId: 'go.nextUsedEditor' },
          { type: 'command', id: 'go.previousUsedEditor', commandId: 'go.previousUsedEditor' },
          { type: 'separator', id: 'go.switchEditor.sep2' },
          { type: 'command', id: 'go.nextEditorInGroup', commandId: 'go.nextEditorInGroup' },
          { type: 'command', id: 'go.previousEditorInGroup', commandId: 'go.previousEditorInGroup' },
          { type: 'command', id: 'go.nextUsedEditorInGroup', commandId: 'go.nextUsedEditorInGroup' },
          { type: 'command', id: 'go.previousUsedEditorInGroup', commandId: 'go.previousUsedEditorInGroup' },
          ...openEditorItems,
        ],
      },
      {
        type: 'submenu',
        id: 'go.switchGroup',
        label: 'Switch Group',
        items: [
          ...[1, 2, 3, 4, 5].map((n) => ({
            type: 'action' as const,
            id: `go.group${n}.menu`,
            label: `Group ${n}`,
            shortcut: `Ctrl+${n}`,
            disabled: n > groupCount || activeGroupIndex === n - 1,
            onSelect: () => {},
          })),
          { type: 'separator', id: 'go.switchGroup.sep1' },
          { type: 'command', id: 'go.lastGroup', commandId: 'go.lastGroup' },
          { type: 'command', id: 'go.nextGroup', commandId: 'go.nextGroup' },
          { type: 'command', id: 'go.previousGroup', commandId: 'go.previousGroup' },
          { type: 'separator', id: 'go.switchGroup.sep2' },
          { type: 'command', id: 'go.groupLeft', commandId: 'go.groupLeft' },
          { type: 'command', id: 'go.groupRight', commandId: 'go.groupRight' },
          { type: 'command', id: 'go.groupAbove', commandId: 'go.groupAbove' },
          { type: 'command', id: 'go.groupBelow', commandId: 'go.groupBelow' },
        ],
      },
      { type: 'separator', id: 'go.sep2' },
      { type: 'command', id: 'go.toFile', commandId: 'go.toFile' },
      { type: 'command', id: 'go.toSymbolInWorkspace', commandId: 'go.toSymbolInWorkspace' },
      { type: 'separator', id: 'go.sep3' },
      { type: 'command', id: 'go.toSymbolInEditor', commandId: 'go.toSymbolInEditor' },
      { type: 'command', id: 'go.toDefinition', commandId: 'go.toDefinition' },
      { type: 'command', id: 'go.toDeclaration', commandId: 'go.toDeclaration' },
      { type: 'command', id: 'go.toTypeDefinition', commandId: 'go.toTypeDefinition' },
      { type: 'command', id: 'go.toImplementations', commandId: 'go.toImplementations' },
      { type: 'command', id: 'go.toReferences', commandId: 'go.toReferences' },
      { type: 'separator', id: 'go.sep4' },
      { type: 'command', id: 'go.toLine', commandId: 'go.toLine' },
      { type: 'command', id: 'go.toBracket', commandId: 'go.toBracket' },
      { type: 'separator', id: 'go.sep5' },
      { type: 'command', id: 'go.nextProblem', commandId: 'go.nextProblem' },
      { type: 'command', id: 'go.previousProblem', commandId: 'go.previousProblem' },
      { type: 'separator', id: 'go.sep6' },
      { type: 'command', id: 'go.nextChange', commandId: 'go.nextChange' },
      { type: 'command', id: 'go.previousChange', commandId: 'go.previousChange' },
    ],
  };
}
