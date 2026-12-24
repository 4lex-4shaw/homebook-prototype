import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { KbCard } from '../components/blocks';
import { NotFound, PageHeader, Paragraphs, useToast } from '../components/ui';
import { alex, ALEX_ID, HOME_CLIENT_ID } from '../data/load';
import { useHousehold } from '../lib/householdContext';
import { exportHeader, packetSave } from '../lib/honest';
import { PhotoImg } from '../components/PhotoImg';
import { effective, splitPacket, splitPacketForProvider } from '../lib/packet';
import { useStore } from '../lib/store';
import { formatDay } from '../lib/time';
import { CATEGORIES, SP_KINDS, audienceLabel, categoryMeta, kindMeta, type KbItem, type SpKind } from '../lib/types';
import { helperSeesVault } from '../lib/permissions';
import { currentVisitLock } from '../components/VaultPanel';

function isKind(value: string | null): value is SpKind {
  return SP_KINDS.some((kind) => kind.id === value);
}

export function PacketPage() {
  const { kind: raw } = useParams();
  const { state } = useStore();
  const { demo } = useHousehold();
  if (!raw || !isKind(raw)) return <NotFound />;
  const meta = kindMeta(raw);
  const helper = state.persona === 'provider';
  const windowOpen = !helper || helperSeesVault({
    helperId: state.activeSpId,
    visits: state.visits,
    clientId: demo ? ALEX_ID : HOME_CLIENT_ID,
    visitWindowLock: currentVisitLock(),
  });
  const helperProvider = helper ? state.providers.find((row) => row.id === state.activeSpId) : undefined;
  const packet = helper && helperProvider ? splitPacketForProvider(state.items, helperProvider) : splitPacket(state.items, raw);
  const packetCard = (item: KbItem) => (
    helper && !windowOpen && (item.category === 'apartment_access' || item.category === 'wifi') ? (
      <article key={item.id} className="card">
        <strong>{item.title}</strong>
        <p className="muted" style={{ margin: '6px 0 0' }}>Codes open 30 minutes before a visit.</p>
      </article>
    ) : (
      <KbCard key={item.id} item={item} handoff />
    )
  );
  const prior = state.sentPackets.filter((row) => row.kind === raw);
  const currentIds = new Set([...packet.specific, ...packet.universal].map((item) => item.id));
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Handoff"
        title={`What a ${meta.label.toLowerCase()} receives`}
        lede={`Notes for a ${meta.label.toLowerCase()}, plus anything the whole home shares.`}
      >
        <Link to="/people" className="btn">
          People
        </Link>
      </PageHeader>
      {prior.map((sent) => {
        const added = [...currentIds].filter((id) => !sent.itemIds.includes(id));
        const titles = added
          .map((id) => state.items.find((item) => item.id === id)?.title)
          .filter(Boolean);
        return (
          <div className="notice" key={sent.id}>
            <strong>{sent.recipientName}</strong> was sent an earlier packet on {formatDay(sent.createdAt)}.
            {titles.length ? ` Added since: ${titles.join(', ')}. A new ${meta.label.toLowerCase()} gets those too.` : ' Nothing new has been added since.'}
          </div>
        );
      })}
      <section className="stack">
        <h2 style={{ margin: 0 }}>
          For {meta.plural} · {packet.specific.length}
        </h2>
        {packet.specific.length ? packet.specific.map((item) => packetCard(item)) : <p className="empty">Nothing is tagged only for {meta.plural}.</p>}
      </section>
      <section className="stack">
        <h2 style={{ margin: 0 }}>For every provider · {packet.universal.length}</h2>
        <p className="muted">Door, Wi-Fi, emergencies, and house rules. These ride along with every handoff.</p>
        {packet.universal.map((item) => packetCard(item))}
      </section>
    </div>
  );
}

export function SharePage() {
  const { state, sendPacket } = useStore();
  const { demo } = useHousehold();
  const [params] = useSearchParams();
  const initial = isKind(params.get('kind')) ? (params.get('kind') as SpKind) : 'dog_walker';
  const [kind, setKind] = useState<SpKind>(initial);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [sentId, setSentId] = useState<string | null>(null);
  const toast = useToast();
  const packet = splitPacket(state.items, kind);
  const items = [...packet.specific, ...packet.universal];
  const sent = state.sentPackets.find((row) => row.id === sentId);
  if (!demo && state.persona === 'provider') {
    return (
      <div className="stack-lg">
        <PageHeader kicker="Portability" title="Only the homeowner can share notes" lede="You can read the notes that were shared with you." back={{ to: '/', label: 'Home' }} />
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Portability"
        title="Share with new provider"
        lede="Builds a packet from the matching notes. It stays in this app."
      />
      <div className="cluster">
        {SP_KINDS.map((row) => (
          <button key={row.id} type="button" className={`chip-button${kind === row.id ? ' chip-on' : ''}`} aria-pressed={kind === row.id} onClick={() => setKind(row.id)}>
            {row.label}
          </button>
        ))}
      </div>
      <section className="card stack">
        <h2 style={{ margin: 0 }}>
          Preview · {items.length} notes
        </h2>
        <p className="muted">
          {packet.specific.length} for {kindMeta(kind).plural}, {packet.universal.length} for everyone.
        </p>
        {items.map((item) => (
          <div key={item.id}>
            <strong>{item.title}</strong>
            <div className="faint">{categoryMeta(item.category).label}</div>
          </div>
        ))}
      </section>
      <form
        className="card stack"
        onSubmit={(event) => {
          event.preventDefault();
          const decision = packetSave({ name, noteCount: items.length });
          if (!decision.ok) {
            toast(decision.reason);
            return;
          }
          const id = sendPacket({ kind, recipientName: name, note, itemIds: items.map((item) => item.id) });
          setSentId(id);
          toast(decision.notice);
        }}
      >
        <label className="field">
          <span className="field-label">New provider</span>
          <input value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Note to include</span>
          <textarea value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button className="btn" type="submit">
          Save a copy on this phone
        </button>
        <p className="faint">This does not text or email anyone.</p>
      </form>
      {sent ? (
        <section className="card stack">
          <h2 style={{ margin: 0 }}>Saved for {sent.recipientName}</h2>
          <p>
            {kindMeta(sent.kind).label} · {sent.itemIds.length} notes · {formatDay(sent.createdAt)}
          </p>
          <p className="muted">{sent.note || 'No extra note.'}</p>
          <Link to={`/packet/${sent.kind}`} className="btn btn-ghost">
            View the live packet
          </Link>
        </section>
      ) : null}
      <section className="stack">
        <h2 style={{ margin: 0 }}>Already shared</h2>
        {state.sentPackets.map((row) => (
          <div className="card" key={row.id}>
            <strong>{row.recipientName}</strong>
            <div className="muted">
              {kindMeta(row.kind).label} · {row.itemIds.length} notes · {formatDay(row.createdAt)}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

export function ExportPage() {
  const { state } = useStore();
  const { demo, name: homeName, address: homeAddress, phone } = useHousehold();
  const header = exportHeader({
    demo,
    name: homeName,
    address: homeAddress,
    demoName: alex.name,
    demoAddress: `${alex.address}, ${alex.cityLine}`,
  });
  const payload = useMemo(
    () => ({
      exportedAt: new Date().toISOString(),
      household: {
        name: header.name,
        address: header.address,
        ...(!demo && phone ? { phone } : {}),
      },
      providers: state.providers,
      visits: state.visits,
      appointments: state.appointments,
      messages: state.messages,
      items: state.items.map((item) => {
        const info = effective(item);
        return {
          id: item.id,
          title: item.title,
          body: item.body,
          category: item.category,
          audience: info.audience,
          why: info.why,
          images: item.images,
          createdAt: item.createdAt,
        };
      }),
    }),
    [state.items, state.providers, state.visits, state.appointments, state.messages, header.name, header.address, demo, phone],
  );

  const download = () => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = header.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Export"
        title="Take the house file with you"
        lede="Download JSON, or print this page."
      >
        <button type="button" className="btn no-print" onClick={download}>
          Download JSON
        </button>
        <button type="button" className="btn btn-ghost no-print" onClick={() => window.print()}>
          Print
        </button>
      </PageHeader>
      <article className="sheet stack">
        <p className="muted">
          {header.name} · {header.address}{!demo && phone ? ` · ${phone}` : ''}
        </p>
        {CATEGORIES.map((category) => {
          const rows = state.items.filter((item) => item.category === category.id);
          if (!rows.length) return null;
          return (
            <section key={category.id} className="stack">
              <h2>{category.label}</h2>
              {rows.map((item) => {
                const info = effective(item);
                return (
                  <section className="card" key={item.id}>
                    <h3 style={{ marginTop: 0 }}>{item.title}</h3>
                    <p className="faint">{audienceLabel(info.audience)}</p>
                    <Paragraphs text={item.body} />
                    <p className="muted">{info.why}</p>
                    {item.images.map((image) => (
                      <figure key={image.id}>
                        <PhotoImg src={image.src} alt={image.caption || item.title} />
                        {image.caption ? <figcaption>{image.caption}</figcaption> : null}
                      </figure>
                    ))}
                  </section>
                );
              })}
            </section>
          );
        })}
      </article>
    </div>
  );
}
