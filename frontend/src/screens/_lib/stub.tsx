import { useI18n } from '../../i18n';
import { Icon } from '../../kit/layout';
import { loc } from '../../mocks';
import { SCREEN_BY_ID } from '../registry';
import { useScreenState } from './useScreenState';

/**
 * Body of a screen that is not built yet. The screens index detects stubs by this identifier: a screen author
 * REMOVES the StubBody usage when building the real screen (that flips the status chip to "built").
 */
export function StubBody({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const { state, role } = useScreenState();
  const screen = SCREEN_BY_ID.get(id);
  const name = screen ? loc(screen.title, lang) : id;
  return (
    <div data-testid="stub-body" className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-hairline-strong bg-surface px-6 py-16 text-center">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-pill bg-sunken text-muted">
        <Icon name="file" width={26} height={26} />
      </span>
      <p className="text-lg font-semibold text-heading">{t('scr.stub.title')}</p>
      <p className="max-w-md text-md text-muted">{t('scr.stub.body', { name })}</p>
      {screen && (
        <p className="text-sm text-subtle">
          <span className="mono-pill">{screen.path}</span>
          <span className="mx-2" aria-hidden="true">
            ·
          </span>
          <span className="mono-pill">
            ?state={state}&amp;role={role}
          </span>
        </p>
      )}
    </div>
  );
}
