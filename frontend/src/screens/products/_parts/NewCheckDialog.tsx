import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Button, Checkbox, Field, Select } from '../../../kit/forms';
import { Dialog } from '../../../kit/overlays';
import { ENVIRONMENTS } from '../../../lib/versioning';
import { isolate } from './helpers';

/** Select values cannot be an empty string. */
const NO_ENV = '__none__';

export interface NewCheckChoice {
  /** The subscriptions the check is for (never empty unless the product has none). */
  subscriptionIds: string[];
  /** 'prod' | 'preprod' | 'dev' | 'test', or '' (none). */
  environment: string;
}

interface Props {
  productName: string;
  subscriptionIds: readonly string[];
  /** The environment offered first (the product's own stage, else its newest version's). */
  defaultEnvironment: string;
  onCancel: () => void;
  onStart: (choice: NewCheckChoice) => void;
}

/**
 * "New check" of a product (user request 2026-12-07): before the report starts, ask WHICH of the product's subscriptions the check is for (a multiple
 * selection, all ticked at first; a single subscription is just shown) and WHICH environment it covers, so the report's details and the version
 * numbering (versions are per product + environment) are right from the start.
 */
export function NewCheckDialog({ productName, subscriptionIds, defaultEnvironment, onCancel, onStart }: Props) {
  const { t } = useI18n();
  const [subs, setSubs] = useState<string[]>([...subscriptionIds]);
  const [environment, setEnvironment] = useState(defaultEnvironment);
  const toggle = (id: string, on: boolean) => setSubs((cur) => (on ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)));
  const needsPick = subscriptionIds.length > 0 && subs.length === 0;
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onCancel();
      }}
      title={t('scr.product-versions.newCheckDlg.title', { name: isolate(productName) })}
      description={t('scr.product-versions.newCheckDlg.desc')}
      footer={
        <>
          <Button variant="primary" disabled={needsPick} onClick={() => onStart({ subscriptionIds: subscriptionIds.filter((id) => subs.includes(id)), environment })}>
            {t('scr.product-versions.newCheckDlg.start')}
          </Button>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-semibold text-heading">{t('scr.product-versions.newCheckDlg.subs')}</legend>
          {subscriptionIds.length === 0 ? (
            <p className="text-sm text-danger">{t('scr.product-versions.newCheckNoSubs')}</p>
          ) : subscriptionIds.length === 1 ? (
            <bdi dir="ltr" className="font-mono text-sm text-muted">
              {subscriptionIds[0]}
            </bdi>
          ) : (
            subscriptionIds.map((id) => <Checkbox key={id} label={<bdi dir="ltr" className="font-mono text-sm">{id}</bdi>} checked={subs.includes(id)} onCheckedChange={(on) => toggle(id, on)} />)
          )}
          {needsPick && <p className="text-sm text-danger">{t('scr.product-versions.newCheckDlg.pickOne')}</p>}
        </fieldset>
        <Field label={t('scr.product-versions.env.label')} hint={t('scr.product-versions.newCheckDlg.envHint')}>
          <Select
            value={environment === '' ? NO_ENV : environment}
            onValueChange={(v) => setEnvironment(v === NO_ENV ? '' : v)}
            options={[{ value: NO_ENV, label: t('scr.product-versions.env.none') }, ...ENVIRONMENTS.map((e) => ({ value: e, label: e }))]}
          />
        </Field>
      </div>
    </Dialog>
  );
}
