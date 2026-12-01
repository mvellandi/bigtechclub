import type { View } from '@effect/ui';
import type { Html } from '@effect/ui/html';
import { AlertCircle, ArrowLeft, SearchX } from 'lucide';
import { icon } from './icon';

type ButtonVariant = 'primary' | 'outline' | 'secondary' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md') {
  return `button button-${variant} button-${size} action-button`;
}

export const routeLink = <Msg>(h: Html.H<Msg>, path: string) => h.a.attr('href', `#${path}`);

export const buttonLink = <Msg>(h: Html.H<Msg>, path: string, variant?: ButtonVariant, size?: ButtonSize) =>
  routeLink(h, path).class(buttonClass(variant, size));

export function pageIntro<Msg>(h: Html.H<Msg>, options: {
  eyebrow?: string;
  title: string;
  intro?: string;
  children?: View.Children<Msg, never>;
}) {
  return h.header.class('page-heading').children(
    options.eyebrow && h.p.class('eyebrow').children(options.eyebrow),
    h.h1(options.title),
    options.intro && h.p.class('intro').children(options.intro),
    options.children,
  );
}

export function backLink<Msg>(h: Html.H<Msg>, path: string, label: string) {
  return routeLink(h, path).class('back-link').children(icon(h, ArrowLeft), label);
}

export function loadingGrid<Msg>(h: Html.H<Msg>, label = 'Loading content', count = 3) {
  return h.div.class('loading-grid').attrs({ role: 'status', 'aria-label': label }).children(
    Array.from({ length: count }, () => h.div.class('animate-pulse rounded-md bg-muted h-52')),
  );
}

export function errorState<Msg>(h: Html.H<Msg>, retry: Msg) {
  return h.div.class('error-state').attr('role', 'alert').children(
    h.div.class('cluster').children(icon(h, AlertCircle), h.strong('The content could not be loaded.')),
    h.p('Check the connection and try the request again.'),
    h.button.class(buttonClass('outline')).on('click', () => retry).children('Try again'),
  );
}

export function emptyState<Msg, C extends View.Children<Msg>>(h: Html.H<Msg>, id: string, title: string, text: string, actions: C) {
  return h.div.class('empty-state').attr('data-review-id', id).children(
    icon(h, SearchX), h.h2(title), h.p(text), actions,
  );
}
