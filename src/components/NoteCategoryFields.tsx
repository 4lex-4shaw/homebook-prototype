import { NOTE_GROUPS, applyNoteCategory, noteDetailForItem, noteGroupForItem, type NoteGroupId } from '../lib/noteCategories';
import type { KbItem } from '../lib/types';

export function NoteCategoryFields({
  item,
  requiredEmpty,
  allowedGroups,
  onPickTask,
  onChange,
}: {
  item: KbItem;
  requiredEmpty?: boolean;
  allowedGroups?: NoteGroupId[];
  /** Tasks have their own form. Without this the picker leaves Tasks out. */
  onPickTask?: () => void;
  onChange: (next: KbItem) => void;
}) {
  const selected = item.noteGroup ?? (requiredEmpty ? '' : noteGroupForItem(item));
  const detail = item.detail ?? (requiredEmpty && !item.noteGroup ? '' : noteDetailForItem(item));
  const groups = allowedGroups?.length ? NOTE_GROUPS.filter((group) => allowedGroups.includes(group.id)) : NOTE_GROUPS.filter((group) => group.id !== 'tasks' || onPickTask);

  const setGroup = (group: NoteGroupId) => {
    if (group === 'tasks') {
      onPickTask?.();
      return;
    }
    onChange(applyNoteCategory({ ...item, detail }, group, detail));
  };

  return (
    <div className="stack note-category-fields" data-testid="note-category-picker">
      <fieldset className="note-category-fieldset">
        <legend className="field-label">Category</legend>
        <div className="cluster" role="radiogroup" aria-label="Category" aria-required="true">
          {groups.map((group) => {
            const on = selected === group.id;
            return (
              <button
                key={group.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={`hb-pill${on ? ' hb-pill-dark' : ''}`}
                data-testid={`note-group-${group.id}`}
                onClick={() => setGroup(group.id)}
              >
                {group.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="field">
        <span className="field-label">Detail (optional)</span>
        <input
          value={detail}
          onChange={(event) => {
            const nextDetail = event.target.value;
            if (selected) onChange(applyNoteCategory(item, selected, nextDetail));
            else onChange({ ...item, detail: nextDetail });
          }}
          placeholder="Kitchen, Miso, Leo…"
          aria-label="Detail (optional)"
          data-testid="note-detail-input"
        />
      </label>
    </div>
  );
}
