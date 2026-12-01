import { Component, UiSchema } from '@effect/ui';
import { Html, HtmlCommand } from '@effect/ui/html';
import { Schema } from 'effect';
import { RotateCcw } from 'lucide';
import { Quiz } from '../data/domain';
import { icon } from './icon';

const Message = UiSchema.TaggedEnum({
  Chose: { index: Schema.Int },
  Checked: {},
  Advanced: {},
  Reset: {},
});
const Start = { index: 0, answer: null, checked: false, correct: false, score: 0 };
const questionTitle = Html.ref('QuestionTitle', 'p');
const resultTitle = Html.ref('ResultTitle', 'h3');
const nextButton = Html.ref('Next', 'button');

const answerOrder = (question: typeof Quiz.Type, index: number) =>
  index % 2 ? [question.distractor, question.correct] : [question.correct, question.distractor];

export const ChapterQuiz = Html.component({
  name: 'ChapterQuiz',
  props: Schema.Struct({ questions: Schema.Array(Quiz) }),
  model: Schema.Struct({
    index: Schema.Int,
    answer: Schema.NullOr(Schema.Int),
    checked: Schema.Boolean,
    correct: Schema.Boolean,
    score: Schema.Int,
  }),
  message: Message,
}).make({
  init: () => Start,
  update: {
    Chose: ($, { index }) => $.evolve({ answer: index }),
    Checked: ($) => {
      const { index, answer, checked } = $.model;
      const question = $.props.questions[index];
      if (checked || answer === null || !question) return $.model;
      const correct = answerOrder(question, index)[answer] === question.correct;
      return $.evolve({ correct, checked: true, score: $.model.score + Number(correct) })
        .run(HtmlCommand.focus(nextButton, () => Component.noop));
    },
    Advanced: ($) => {
      if (!$.model.checked) return $.model;
      const index = $.model.index + 1;
      return $.set({ ...Start, index, score: $.model.score }).run(index === $.props.questions.length
        ? HtmlCommand.focus(resultTitle, () => Component.noop)
        : HtmlCommand.focus(questionTitle, () => Component.noop));
    },
    Reset: ($) => $.set(Start).run(HtmlCommand.focus(questionTitle, () => Component.noop)),
  },
  view: (h, { index, answer, checked, correct, score }) => {
    const questions = h.props.questions;
    const question = questions[index];
    if (!question) {
      return h.div.class('quiz').children(
        h.p.class('eyebrow').children('Knowledge check complete'),
        h.h3.ref(resultTitle).attr('tabindex', '-1').children(`${score} of ${questions.length} correct`),
        h.p.class('intro').children('Review the chapter whenever a question needs another look. Your score stays in this page view.'),
        h.div.class('actions').children(
          h.button.class('button button-outline button-md').on('click', Message.Reset()).children(icon(h, RotateCcw), 'Try again'),
        ),
      );
    }
    return h.form.class('quiz').on('submit', Message.Checked()).children(
      h.p.ref(questionTitle).class('quiz-progress').attr('tabindex', '-1')
        .children(`Question ${index + 1} of ${questions.length}`),
      h.fieldset.disabled(checked).children(
        h.legend(question.prompt),
        answerOrder(question, index).map((choice, choiceIndex) =>
          h.label.class('quiz-choice').children(
            h.input.attrs({ type: 'radio', name: `question-${index}`, required: '' })
              .value(String(choiceIndex)).checked(answer === choiceIndex).on('change', Message.Chose({ index: choiceIndex })),
            h.span(choice),
          ),
        ),
      ),
      checked && h.p.class('quiz-feedback').attr('role', 'status')
        .children(h.strong(correct ? 'Correct. ' : 'Review this one. '), question.rationale),
      h.div.class('actions').children(checked
        ? h.button.ref(nextButton).class('button button-primary button-md').attr('type', 'button').on('click', Message.Advanced())
          .children(index + 1 === questions.length ? 'See results' : 'Next question')
        : h.button.class('button button-primary button-md').attr('type', 'submit').children('Check answer')),
    );
  },
});
