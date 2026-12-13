import React from "react";
import Link from "next/link";
import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import { CodeBlock } from "./CodeBlock";
import { Callout } from "./Callout";
import { StatusBadge } from "./StatusBadge";

const mdxComponents = {
  pre: (props: React.ComponentPropsWithoutRef<"pre">) => (
    <CodeBlock>{props.children}</CodeBlock>
  ),
  Callout,
  StatusBadge,
  a: ({
    href = "",
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    if (href.startsWith("/")) {
      return (
        <Link href={href} {...rest}>
          {children}
        </Link>
      );
    }
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
    );
  },
};

export async function MdxRenderer({ source }: { source: string }) {
  return (
    <div className="nova-prose">
      <MDXRemote
        source={source}
        components={mdxComponents}
        options={{
          mdxOptions: {
            remarkPlugins: [remarkGfm],
            rehypePlugins: [rehypeSlug],
          },
        }}
      />
    </div>
  );
}
