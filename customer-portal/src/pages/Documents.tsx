import { useState } from 'react';
import { DOC_CATEGORIES } from '../../../shared/customerportal';
import { labelOf } from '../../../shared/core';
import { useLoad } from '../api';
import { useT } from '../i18n';
import { Card, Empty, Loading, Uploader, when } from '../ui';

const CATS = DOC_CATEGORIES.map((c) => [c[0], c[1]] as const);
export function Documents() {
  const { t, tl } = useT();
  const { data, error, reload } = useLoad('/c/documents', { cache: true });
  const [cat, setCat] = useState('all');
  const [upCat, setUpCat] = useState('other');
  if (!data) return <Loading error={error} onRetry={reload} />;
  const present = [...new Set(data.files.map((f: any) => f.category))] as string[];
  const files = data.files.filter((f: any) => cat === 'all' || f.category === cat);
  return <div className="fade">
    <h1>{t('doc.title')}</h1>
    <div className="tabs" role="tablist">
      <button type="button" role="tab" aria-selected={cat === 'all'} onClick={() => setCat('all')}>{t('doc.all')} ({data.files.length})</button>
      {present.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}>{tl(labelOf(CATS as any, c))}</button>)}
    </div>
    <div className="grid2">
      <Card>{!files.length ? <Empty icon="🗂️" text={t('doc.none')} /> : files.map((f: any) => <div key={f.id} className="doc">
        <span className="ficon">{String(f.filename).split('.').pop()?.toUpperCase()}</span>
        <span className="grow"><b>{f.title || f.filename}</b><div className="muted small">{tl(labelOf(CATS as any, f.category))} · {t('doc.version')} {f.version ?? 1} · {when(f.uploaded_at)}{f.uploaded_by_name ? ` · ${t('doc.by')} ${f.uploaded_by_name}` : ''}</div></span>
        <a className="btn" href={`/api/c/files/${f.id}`} aria-label={`${t('doc.download')} ${f.filename}`}>⬇</a></div>)}
      </Card>
      <Card title={`⬆️ ${t('doc.upload')}`}>
        <div className="field" style={{ marginBottom: 10 }}><label htmlFor="cat">{t('doc.category')}</label>
          <select id="cat" value={upCat} onChange={(e) => setUpCat(e.target.value)}>{DOC_CATEGORIES.filter((c) => c[2]).map((c) => <option key={c[0]} value={c[0]}>{tl(c[1])}</option>)}</select></div>
        <Uploader category={upCat} onDone={reload} />
      </Card>
    </div>
  </div>;
}
