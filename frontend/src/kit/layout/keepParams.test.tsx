import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { setLang } from '../forms/testUtils';
import { Button } from '../forms/Button';
import { AppLink, LinkButton, SectionTabs, keepParams, keepParamsRouter, keptSearch, useKeepParams } from '.';

beforeEach(() => {
  localStorage.clear();
  setLang('en');
});

describe('keepParams', () => {
  it('keeps only the reviewer-view parameters, not page parameters', () => {
    expect(keptSearch('?role=viewer&state=empty&product=x&finding=F-1').toString()).toBe('state=empty&role=viewer');
  });

  it('adds the kept parameters to internal paths, preserving the target query and hash', () => {
    expect(keepParams('/mock/report/findings', '?role=viewer')).toBe('/mock/report/findings?role=viewer');
    expect(keepParams('/mock/products/scans?product=a#top', '?role=viewer&state=error')).toBe('/mock/products/scans?product=a&state=error&role=viewer#top');
  });

  it('lets the target win when it sets a kept parameter itself', () => {
    expect(keepParams('/mock/x?role=admin', '?role=viewer')).toBe('/mock/x?role=admin');
  });

  it('leaves external, mailto, protocol-relative and hash-only targets alone', () => {
    for (const to of ['https://example.com/a', 'mailto:a@b.c', '//cdn.example/x', '#main']) expect(keepParams(to, '?role=viewer')).toBe(to);
  });

  it('is a no-op without kept parameters', () => {
    expect(keepParams('/mock/x?product=a', '?product=b')).toBe('/mock/x?product=a');
  });
});

describe('AppLink / LinkButton / useKeepParams', () => {
  function Probe() {
    const k = useKeepParams();
    return <span data-testid="probe">{k.href('/mock/library/files')}</span>;
  }

  it('AppLink carries ?role and ?state; keep={false} drops them; outside a router it is a plain anchor', () => {
    render(
      <MemoryRouter initialEntries={['/a?role=viewer&state=readonly']}>
        <AppLink to="/mock/library/files">kept</AppLink>
        <AppLink to="/mock/library/files" keep={false}>
          dropped
        </AppLink>
        <LinkButton to="/mock/overview/dashboard">button look</LinkButton>
        <Probe />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'kept' })).toHaveAttribute('href', '/mock/library/files?state=readonly&role=viewer');
    expect(screen.getByRole('link', { name: 'dropped' })).toHaveAttribute('href', '/mock/library/files');
    expect(screen.getByRole('link', { name: 'button look' })).toHaveAttribute('href', '/mock/overview/dashboard?state=readonly&role=viewer');
    expect(screen.getByTestId('probe')).toHaveTextContent('/mock/library/files?state=readonly&role=viewer');
  });

  it('LinkButton carries every class of the kit Button (minus the disabled-only ones), so the two stay in sync', () => {
    for (const variant of ['primary', 'secondary', 'ghost'] as const) {
      const { unmount } = render(
        <MemoryRouter>
          <Button variant={variant}>b</Button>
          <LinkButton variant={variant} to="/x">
            l
          </LinkButton>
        </MemoryRouter>,
      );
      const button = screen.getByRole('button').className.split(/\s+/).filter((c) => c && !c.startsWith('disabled:') && !c.startsWith('aria-disabled:'));
      const link = new Set(screen.getByRole('link').className.split(/\s+/));
      expect(button.filter((c) => !link.has(c)), variant).toEqual([]);
      unmount();
    }
  });
});

describe('keepParamsRouter', () => {
  const routes = [{ path: '*', element: <p>page</p> }];

  it('keeps the view parameters on a page change, also for object targets', async () => {
    const router = keepParamsRouter(createMemoryRouter(routes, { initialEntries: ['/a?role=viewer&state=error'] }));
    await router.navigate('/b?x=1');
    expect(router.state.location.pathname + router.state.location.search).toBe('/b?x=1&state=error&role=viewer');
    await router.navigate({ pathname: '/c', search: '?y=2' });
    expect(router.state.location.search).toBe('?y=2&state=error&role=viewer');
  });

  it('does not re-add a parameter a screen removed on purpose on the SAME page, and passes numbers through', async () => {
    const router = keepParamsRouter(createMemoryRouter(routes, { initialEntries: ['/a?role=viewer'] }));
    await router.navigate('/a?filter=1');
    expect(router.state.location.search).toBe('?filter=1');
    await router.navigate('/b');
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe('/a');
  });

  it('works through RouterProvider links as well', async () => {
    const router = keepParamsRouter(createMemoryRouter([{ path: '*', element: <AppLink to="/z">go</AppLink> }], { initialEntries: ['/a?role=editor'] }));
    render(<RouterProvider router={router} />);
    expect(screen.getByRole('link', { name: 'go' })).toHaveAttribute('href', '/z?role=editor');
  });
});

describe('SectionTabs', () => {
  it('is a labelled nav of links; only the active one has aria-current="page"', () => {
    render(
      <MemoryRouter initialEntries={['/x?role=viewer']}>
        <SectionTabs label="Governance sections" activeId="b" tabs={[{ id: 'a', label: 'One', to: '/a' }, { id: 'b', label: 'Two', to: '/b' }]} />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Governance sections' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('aria-current'))).toEqual([null, 'page']);
    expect(links[0]).toHaveAttribute('href', '/a?role=viewer');
  });
});
