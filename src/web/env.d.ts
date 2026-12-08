/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Saved (or, in the editor preview, unsaved) site settings from src/site/content.js */
    site: any;
    /** Free bots for the visitor */
    limit: number;
    loggedIn: boolean;
    admin: boolean;
    /** HTTP status for the page */
    status?: number;
    /** Stylesheet with the brand color; the preview uses the draft's */
    themeHref?: string;
  }
}
