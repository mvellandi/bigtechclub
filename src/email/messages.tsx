// The exported files of the chapter announcement. export-plugin.tsx loads this module at runtime, so the template
// and its fixture data are not Vite config dependencies: an edit to them does not restart the dev server.
import React from 'react';
import { render, toPlainText } from 'react-email';
import { ChapterAnnouncement } from './chapter-announcement.tsx';
import { announcement, subject } from './fixture.ts';

export async function exportMessage() {
  const html = await render(<ChapterAnnouncement {...announcement} />);
  return [
    { name: 'index.html', type: 'text/html', body: html },
    { name: 'chapter-announcement.txt', type: 'text/plain', body: toPlainText(html) + '\n' },
    { name: 'message.json', type: 'application/json', body: JSON.stringify({ subject, preheader: announcement.preheader }, null, 2) + '\n' },
  ];
}
