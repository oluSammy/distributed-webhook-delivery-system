import { z } from "@hono/zod-openapi";

z.config({
  customError: (issue) => {
    switch (issue.code) {
      case "too_small": {
        const min = Number(issue.minimum);
        if (issue.origin === "array" || issue.origin === "set") {
          return min === 1 ? "Add at least one" : `Add at least ${min}`;
        }
        if (issue.origin === "string") {
          return min === 1 ? "Can't be empty" : `Must be at least ${min} characters`;
        }
        if (issue.origin === "number" || issue.origin === "int") {
          return issue.inclusive === false ? `Must be more than ${min}` : `Must be ${min} or more`;
        }
        return undefined;
      }
      case "too_big": {
        const max = Number(issue.maximum);
        if (issue.origin === "array" || issue.origin === "set") {
          return `No more than ${max} allowed`;
        }
        if (issue.origin === "string") {
          return `Must be ${max} characters or fewer`;
        }
        if (issue.origin === "number" || issue.origin === "int") {
          return issue.inclusive === false ? `Must be less than ${max}` : `Must be ${max} or less`;
        }
        return undefined;
      }
      case "invalid_type":
        if (issue.input === undefined) {
          return "Required";
        }
        if (issue.expected === "int") {
          return "Must be a whole number";
        }
        if (issue.expected === "number") {
          return "Must be a number";
        }
        if (issue.expected === "string") {
          return "Must be text";
        }
        return undefined;
      case "invalid_format":
        if (issue.format === "url") {
          return "Must be a full URL, like https://example.com/webhooks";
        }
        if (issue.format === "uuid") {
          return "Must be an id, like 01a224d5-4efd-718d-964a-3e1a1f4c9de8";
        }
        return undefined;
      default:
        // Zod's own message.
        return undefined;
    }
  },
});
