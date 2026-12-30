import { Link, useNavigate } from 'react-router-dom';
import { listAccountHomes } from '../lib/account';
import { useHousehold } from '../lib/householdContext';
import { userHomeNotes } from '../lib/homeNotes';
import { useStore } from '../lib/store';
import { isTask, taskAppliesTo, taskAssigneeLabel } from '../lib/tasks';
import type { KbItem, Provider } from '../lib/types';
import { useProviderTasks, type ProviderHomeTask } from '../lib/useProviderTasks';
import { useToast } from './ui';

const openTasks = (items: KbItem[]) => items.filter((item) => isTask(item) && !item.taskDoneAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
const openElsewhereTasks = (items: ProviderHomeTask[]) => items.filter((row) => isTask(row.item) && !row.item.taskDoneAt).sort((a, b) => b.item.createdAt.localeCompare(a.item.createdAt));

/** Everything this provider still has to do, in the open home and in every other home they work in. */
export function ProviderTasks({ provider }: { provider: Provider }) {
  const { state } = useStore();
  const { demo, name, openAccountHome } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const others = useProviderTasks(!demo).filter((home) => openElsewhereTasks(home.tasks).length);
  const here = openTasks(userHomeNotes(state.items)).filter((item) => taskAppliesTo(item, provider));
  const total = here.length + others.reduce((sum, home) => sum + openElsewhereTasks(home.tasks).length, 0);

  const openElsewhere = async (homeId: string, taskId: string) => {
    try {
      const home = (await listAccountHomes()).find((row) => row.id === homeId && row.role === 'provider');
      if (!home) throw new Error('missing');
      await openAccountHome(home);
      navigate(`/knowledge/${taskId}`);
    } catch {
      toast('That home did not open. Try again.');
    }
  };

  const line = (item: KbItem, label: string) => (
    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <strong>{item.title}</strong>
      <span className="muted" style={{ display: 'block', fontSize: 13 }}>{label}</span>
    </span>
  );

  return (
    <section className="card stack" data-testid="provider-tasks">
      <div className="split">
        <strong>Your tasks</strong>
        <span className="hb-pill" data-testid="provider-task-count">{total} to do</span>
      </div>
      {total === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing to do right now. Tasks an owner assigns to you show up here.</p> : null}
      {here.length ? (
        <div className="stack" style={{ gap: 6 }} data-testid="provider-tasks-here">
          {others.length ? <span className="muted" style={{ fontSize: 13 }}>{name || 'This home'}</span> : null}
          <div className="tree-children">
            {here.map((item) => (
              <Link key={item.id} to={`/knowledge/${item.id}`} className="v3-tree-row">
                {line(item, taskAssigneeLabel(item, state.providers, provider.id))}
                <span className="hb-pill">Open</span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
      {others.map((home) => (
        <div key={`${home.homeId}:${home.spId}`} className="stack" style={{ gap: 6 }} data-testid="provider-tasks-other-home">
          <span className="muted" style={{ fontSize: 13 }}>{[home.homeName, home.homeAddress].filter(Boolean).join(' · ')}</span>
          <div className="tree-children">
            {openElsewhereTasks(home.tasks).map((row) => (
              <button
                key={row.item.id}
                type="button"
                className="v3-tree-row"
                style={{ background: 'none', border: 0, padding: 0, width: '100%', textAlign: 'left', font: 'inherit' }}
                onClick={() => void openElsewhere(home.homeId, row.item.id)}
              >
                {line(row.item, row.assigneeLabel)}
                <span className="hb-pill">Open home</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
