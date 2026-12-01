export interface PreviewGroup {
  name: string;
  /** Variant ID. The review board lists only groups with an ID and an entry. */
  id?: string;
  /** Variant entry URL without a route or scenario. */
  entry?: string;
  /** Returns the variant's route ID for a path, or undefined when the variant has no page for it. */
  routeAt?: (pathname: string) => string | undefined;
  links: { label: string; href: string }[];
}

export interface ExperienceManifest {
  name: string;
  href: string;
  previews: PreviewGroup[];
}
