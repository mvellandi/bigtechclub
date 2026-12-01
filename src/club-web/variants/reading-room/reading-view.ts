import { Html } from '@effect/ui/html';
import { ArrowLeft, ArrowRight, ArrowUpRight } from 'lucide';
import type { Book, Chapter } from '../../../data/domain';
import { ChapterQuiz } from '../../../ui/chapter-quiz';
import { icon } from '../../../ui/icon';
import { readingRoomRoute as routes } from '../../route-definitions';

const chapterHref = (slug: string) => routes.chapter.href({ params: { slug } });

export function contents<Msg>(h: Html.H<Msg>, book: typeof Book.Type) {
  const first = book.chapters[0];
  return [
    h.section.class('rr-contents-hero').attr('aria-labelledby', 'rr-book-title').children(
      h.div.class('rr-edition').children(h.span('Big Tech Club'), h.span('Open edition · 01')),
      h.div.class('rr-title-block').children(
        h.p.class('rr-overline').children('A book about building useful AI systems'),
        h.h1.id('rr-book-title').children(book.title),
        h.p.class('rr-subtitle').children(book.subtitle),
      ),
      h.div.class('rr-book-intro').children(
        h.p(book.description),
        first && h.a.class('rr-start').attr('href', chapterHref(first.slug)).children('Begin with chapter one', icon(h, ArrowRight)),
      ),
    ),
    h.section.class('rr-contents').attr('aria-labelledby', 'rr-contents-title').children(
      h.div.class('rr-section-heading').children(
        h.h2.id('rr-contents-title').children('Table of contents'),
        h.p(`${book.chapters.length} chapters · Read at your own pace`),
      ),
      h.ol.children(book.chapters.map((chapter, index) => h.li.children(
        h.a.attr('href', chapterHref(chapter.slug)).children(
          h.span.class('rr-chapter-number').children(String(index + 1).padStart(2, '0')),
          h.span.class('rr-chapter-description').children(h.strong(chapter.title), h.span(chapter.summary)),
          icon(h, ArrowUpRight),
        ),
      ))),
    ),
  ];
}

export function article<Msg>(h: Html.H<Msg>, book: typeof Book.Type, chapter: typeof Chapter.Type) {
  const index = book.chapters.indexOf(chapter);
  const previous = book.chapters[index - 1];
  const next = book.chapters[index + 1];
  const questions = chapter.quiz.length;
  return [
    h.a.class('rr-back-link').attr('href', routes.home.href()).children(icon(h, ArrowLeft), 'Table of contents'),
    h.header.class('rr-chapter-header').children(
      h.div.class('rr-chapter-meta').children(h.p(book.title), h.p(`Chapter ${index + 1} of ${book.chapters.length}`)),
      h.h1(chapter.title),
      h.p.class('rr-chapter-summary').children(chapter.summary),
    ),
    h.div.class('rr-chapter-layout').children(
      h.nav.class('rr-book-navigation').attr('aria-label', 'Book chapters').children(
        h.p('In this book'),
        h.ol.children(book.chapters.map((entry, i) => h.li.children(
          h.a.attrs({ href: chapterHref(entry.slug), 'aria-current': entry.slug === chapter.slug ? 'page' : undefined })
            .children(h.span(String(i + 1).padStart(2, '0')), entry.title),
        ))),
      ),
      h.div.class('rr-reading-column').children(
        h.article.class('rr-article').children(
          chapter.sections.map((section, i) => h.section(
            h.h2(h.span(String(i + 1).padStart(2, '0')), section.heading), h.p(section.text),
          )),
          h.section.class('rr-practice').children(
            h.p.class('rr-overline').children('From reading to practice'),
            h.h2('Put this chapter to work'),
            h.ol.class('rr-steps').children(chapter.steps.map((step) => h.li(step))),
          ),
          h.aside.class('rr-field-note').children(h.p('Field note'), h.blockquote(chapter.callout)),
          h.section.class('rr-knowledge-check').children(
            h.p.class('rr-overline').children('Pause and reflect'),
            h.h2('Check your understanding'),
            h.p(`${questions} ${questions === 1 ? 'question' : 'questions'} with feedback. Your answers stay in this page view.`),
            ChapterQuiz(h, { key: chapter.slug, props: { questions: chapter.quiz } }),
          ),
        ),
        h.nav.class('rr-pagination').attr('aria-label', 'Chapter navigation').children(
          previous && h.a.class('rr-previous').attrs({ href: chapterHref(previous.slug), 'aria-label': `Previous chapter: ${previous.title}` })
            .children(icon(h, ArrowLeft), h.span(h.small('Previous chapter'), ' ', h.strong(previous.title))),
          next && h.a.class('rr-next').attrs({ href: chapterHref(next.slug), 'aria-label': `Next chapter: ${next.title}` })
            .children(h.span(h.small('Next chapter'), ' ', h.strong(next.title)), icon(h, ArrowRight)),
        ),
        !next && h.section.class('rr-end').attr('aria-labelledby', 'rr-end-title').children(
          h.p.class('rr-overline').children('End of the book'),
          h.h2.id('rr-end-title').children('You have reached the final page.'),
          h.p('Return to the table of contents to revisit any chapter.'),
          contentsLink(h),
        ),
      ),
    ),
  ];
}

export function contentsLink<Msg>(h: Html.H<Msg>, label = 'Return to table of contents') {
  return h.a.class('rr-text-link').attr('href', routes.home.href()).children(label, icon(h, ArrowRight));
}
