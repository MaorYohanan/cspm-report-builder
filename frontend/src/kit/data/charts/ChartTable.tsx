import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';

/**
 * Visually hidden data table: the accessible equivalent of a chart (the svg itself is role="img" with a name).
 * `rows` are [label, value] cells already formatted.
 */
export function ChartTable({ caption, rows, headers }: { caption: string; rows: ReactNode[][]; headers?: [string, string] }) {
  const { t } = useI18n();
  const [h1, h2] = headers ?? [t('kit.data.chart.label'), t('kit.data.chart.value')];
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{h1}</th>
          <th scope="col">{h2}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <th scope="row">{r[0]}</th>
            <td>{r[1]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
