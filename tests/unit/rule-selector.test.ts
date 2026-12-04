// @vitest-environment happy-dom
// The class selector that Save writes to edits.css: short, no review attributes, and exactly the selected elements.
import { expect, test } from 'vitest';
import { ruleFor } from '../../src/workspace/review/selection.ts';

function page(html: string) {
  document.body.innerHTML = `<div id="root" class="field-quest"><main data-route-id="book">${html}</main></div>`;
  return (selector: string) => [...document.querySelectorAll(selector)];
}

test('a page part gives the context: the book intro, not every intro', () => {
  const find = page(`<section class="book-hero"><header class="page-heading"><h1>Book</h1><p class="intro">One</p></header></section>
    <section class="chapters"><p class="intro">Two</p></section>`);
  const [intro] = find('.book-hero .intro');
  expect(ruleFor(intro, [intro])).toBe('.book-hero .intro');
});

test('every instance of a repeated element shares one rule; one instance gets a structural path', () => {
  const find = page(`<section class="directory"><ul class="cards">
    <li class="card"><a class="name" data-review-id="card">A</a></li><li class="card"><a class="name">B</a></li></ul></section>`);
  const names = find('.name');
  expect(ruleFor(names[0], names)).toBe('.directory .name');
  expect(ruleFor(names[1], [names[1]])).toBe('.cards > li.card:nth-of-type(2) > a.name');
});

test('an element without classes uses its tag in the nearest page part', () => {
  const find = page('<article class="post"><p>Text</p></article><p>Other</p>');
  const [text] = find('.post p');
  expect(ruleFor(text, [text])).toBe('.post p');
});
