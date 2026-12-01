---
title: Architecture Principles
status: working-principles
updated_at: "2026-11-20"
scope: static-applications-and-independent-visual-assets
---

# Architecture Principles

## Current constraints

Keep the main application deployable as static files on GitHub Pages. Use Vite and publish the build to `docs/`. Preserve the required HTML entry points and CNAME content.

Use local JSON fixtures behind Effect services. Decode fixture data with Effect Schema. Provide services with Layers. An application mount owns its Query cache and fixture scenario. Cache immutable fixture results for that mount and invalidate the relevant Query when a user retries. Use stable record IDs as Query arguments. Keep private credentials and privileged operations out of browser code.

The development root opens the workspace launcher. The production root opens the default Club Web variation. Club Web and the mock Twitter profile have separate HTML entries.

## Target exploration model

A microsite belongs to a route and has its own purpose. A microsite configuration records its available variants and its default variant in code.

A microsite variant is a complete, named creation. It can own its application entry, rendered markup, styles, routes, pages, components, and local assets. Loading a microsite selects its default variant unless a development override is active.

Use the same model for other route-level microsite concepts. Use dynamic imports to keep variants separate and load only the selected creation.

## Shared library

Keep reusable resources outside individual microsites. Organize them by semantic type and give each creation a distinct name.

Color themes must be variant-agnostic. Define semantic color tokens rather than application-specific values. Provide light and dark palettes where the theme supports both modes.

Components need explicit public contracts. Define their props, events, data requirements, keyboard behavior, and customization points. A shared component must not import pages, fixtures, routes, or styles from its originating application.

Apply the same independence principle to animation patterns, easing curves, tiles, illustrations, shaders, and other assets. Document their inputs, outputs, dependencies, and rendering requirements.

Promote a local resource to the shared library when another creation needs it. Use an adapter at the application boundary when an existing resource does not satisfy the new contract. Avoid adding unrelated options to shared resources.

## Existing and custom implementations

Prefer Effect UI Kit for standard controls. Keep one owner for focus, selection, and keyboard handling per control.

Do not create complex controls such as date pickers from scratch without a demonstrated need. Avoid implementing the same focus, keyboard, selection, or popup behavior twice.

Check licenses, accessibility, maintenance, bundle size, runtime performance, and visual adaptability before adopting an implementation. Keep project-specific styling under project control.

Reserve custom implementation for requirements that existing resources cannot meet cleanly. Keep custom resources independent and reusable by default.

## Composition and development tooling

Each app owns its development preview manifest. The launcher consumes a name, entry URL, and groups of labeled links. Club Web derives its groups from its variant registry. The launcher renders these manifests with Effect UI.

A variant selects a named design. A scenario selects a repeatable state. Use route parameters for existing application state. Use a development-only fixture override when the state requires different data. A preview URL should reproduce its named state in a fresh tab.

Club Web compares stable Effect UI route IDs before offering same-page navigation. Each variant declares its supported subset of the shared route definitions. The target home remains available when routes differ.

Introduce a composition manifest when a real page needs interchangeable components. Declare a semantic slot and its contract at that point.

A complete microsite variant may change its routes and workflows. A page variant should preserve the route's user journey and data contract. Use another microsite variant when those boundaries change.

Development tooling may select microsite, page, and component variants. Keep it out of production builds. Keep committed defaults in code and exploratory overrides visible in the development URL.

Do not recreate Storybook or a general visual editor. Add tooling after multiple real variants establish the required interactions.

The development review board (`/review/`) reads the launcher manifests. A preview group that declares an `id` and an `entry` can appear on the board. Mark reviewable elements with `data-review-id` (the element kind) and, for repeated instances, `data-review-key` (a stable data key such as a member slug). Mark the main element with `data-route-id`. Mark a page state for a missing record with `data-review-id="not-found"`. These attributes are stable review identities. Do not use them for styling or behavior.

A manifest group can also declare `routeAt`, which maps a path to the variant's route ID. The board uses it to give focus only to variants that have the route.

The board edits a fixed set of longhand CSS properties in the previews and records them, with notes, as a change set. It never writes source files. A coding agent applies an exported change set. See `central/review-board.md`.

## Rendering, accessibility, and performance

Use one Effect UI BrowserHost per browser entry. Keep Club Web's hash router and each app's Query cache in its root scope. Twitter is a single-page preview with document-query variant and scenario selection. Dispose that scope on a hot update. Use Commands for browser effects and Subscriptions for ongoing events.

Pin Effect UI and Effect UI Kit to the same immutable snapshot. Verify mount, routing, controls, and iframe ownership before updating the pins. Run the production preview tests against the files in `docs/`.

Vite uses React Email only to generate the static email files. Browser applications use Effect UI.

Scope variant styles so that one creation cannot unintentionally change another. Remount the application when a complete microsite variant changes.

Treat semantic HTML, keyboard operation, focus management, responsive behavior, and reduced motion as requirements.

Lazy-load expensive graphics and motion resources. Provide usable fallbacks for WebGL and shader failures. Do not make essential content or navigation depend on a graphics effect.

Validate shared resources in more than one consuming context when possible. Check each selected composition for accessibility, overflow, console errors, and production-build correctness.

## Non-goals

Do not build a local or production backend for visual exploration.

Do not force every creation into one layout or component hierarchy.

Do not build a universal component with a large configuration surface.

Do not require a separate Git branch for each visual creation.
