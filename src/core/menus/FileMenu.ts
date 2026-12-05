import type { TopMenuSpec, MenuItemNode } from '../commands/MenuManager';
import type { RecentEntry } from '../services/RecentItemsService';
import type { IdeProfile } from '../services/ProfileService';

export interface FileMenuDeps {
  autoSave: boolean;
  profiles: IdeProfile[];
  recentItems: RecentEntry[];
  onOpenRecent: (item: RecentEntry) => void;
  onClearRecent: () => void;
  onOpenWithProfile: (profileId: string) => void;
}

export function buildFileMenu(deps: FileMenuDeps): TopMenuSpec {
  const profileItems: MenuItemNode[] = [
    ...deps.profiles.map((p) => ({
      type: 'action' as const,
      id: `file.profile.${p.id}`,
      label: p.name,
      onSelect: () => deps.onOpenWithProfile(p.id),
    })),
    { type: 'separator', id: 'file.profile.sep' },
    { type: 'command', id: 'file.newWindowWithProfile.manage', commandId: 'file.newWindowWithProfile' },
  ];

  const recentMenuItems: MenuItemNode[] =
    deps.recentItems.length > 0
      ? [
          ...deps.recentItems.map((item, idx) => ({
            type: 'action' as const,
            id: `file.recent.${idx}.${item.path}`,
            label: `${item.label} (${item.kind})`,
            onSelect: () => deps.onOpenRecent(item),
          })),
          { type: 'separator', id: 'file.recent.sep' },
          {
            type: 'action',
            id: 'file.recent.clear',
            label: 'Clear Recently Opened',
            onSelect: deps.onClearRecent,
          },
        ]
      : [
          {
            type: 'action',
            id: 'file.recent.empty',
            label: 'No recent items yet',
            disabled: true,
            onSelect: () => {},
          },
        ];

  return {
    id: 'File',
    label: 'File',
    items: [
      { type: 'command', id: 'file.newTextFile', commandId: 'file.newTextFile' },
      { type: 'command', id: 'file.newFileDialog', commandId: 'file.newFileDialog' },
      { type: 'command', id: 'file.newWindow', commandId: 'file.newWindow' },
      { type: 'submenu', id: 'file.newWindowWithProfile', label: 'New Window with Profile', items: profileItems },
      { type: 'separator', id: 'file.sep1' },
      { type: 'command', id: 'file.openFile', commandId: 'file.openFile' },
      { type: 'command', id: 'file.openFolder', commandId: 'file.openFolder' },
      { type: 'command', id: 'file.openWorkspaceFromFile', commandId: 'file.openWorkspaceFromFile' },
      { type: 'submenu', id: 'file.openRecent', label: 'Open Recent', items: recentMenuItems },
      { type: 'separator', id: 'file.sep2' },
      { type: 'command', id: 'file.addFolderToWorkspace', commandId: 'file.addFolderToWorkspace' },
      { type: 'command', id: 'file.saveWorkspaceAs', commandId: 'file.saveWorkspaceAs' },
      { type: 'command', id: 'file.duplicateWorkspace', commandId: 'file.duplicateWorkspace' },
      { type: 'separator', id: 'file.sep3' },
      { type: 'command', id: 'file.save', commandId: 'file.save' },
      { type: 'command', id: 'file.saveAs', commandId: 'file.saveAs' },
      { type: 'command', id: 'file.saveAll', commandId: 'file.saveAll' },
      { type: 'separator', id: 'file.sep4' },
      {
        type: 'submenu',
        id: 'file.share',
        label: 'Share',
        items: [
          { type: 'command', id: 'file.shareWorkspacePath', commandId: 'file.shareWorkspacePath' },
          { type: 'command', id: 'file.shareActiveFilePath', commandId: 'file.shareActiveFilePath' },
          { type: 'command', id: 'file.shareWorkspaceSummary', commandId: 'file.shareWorkspaceSummary' },
        ],
      },
      { type: 'separator', id: 'file.sep5' },
      {
        type: 'command',
        id: 'file.toggleAutoSave',
        commandId: 'file.toggleAutoSave',
        checked: () => deps.autoSave,
      },
      {
        type: 'submenu',
        id: 'file.preferences',
        label: 'Preferences',
        items: [
          { type: 'command', id: 'file.pref.settings', commandId: 'view.settings' },
          { type: 'command', id: 'file.pref.shortcuts', commandId: 'view.keyboardShortcuts' },
          { type: 'command', id: 'file.pref.profiles', commandId: 'file.newWindowWithProfile' },
          {
            type: 'command',
            id: 'file.pref.autoSave',
            commandId: 'file.toggleAutoSave',
            checked: () => deps.autoSave,
          },
        ],
      },
      { type: 'separator', id: 'file.sep6' },
      { type: 'command', id: 'file.revert', commandId: 'file.revert' },
      { type: 'command', id: 'file.closeEditor', commandId: 'file.closeEditor' },
      { type: 'command', id: 'file.closeFolder', commandId: 'file.closeFolder' },
      { type: 'command', id: 'file.closeWindow', commandId: 'file.closeWindow' },
      { type: 'separator', id: 'file.sep7' },
      { type: 'command', id: 'file.exit', commandId: 'file.exit' },
    ],
  };
}
