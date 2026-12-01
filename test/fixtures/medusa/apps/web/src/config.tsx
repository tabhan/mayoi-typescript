import type { ComponentConfig, Config } from "@puckeditor/core"

export const Card: ComponentConfig<{ title: string }> = {
  fields: { title: { type: "text" } },
  render: ({ title }) => <div>{title}</div>,
}

const Banner = { render: () => <div>banner</div> }

export const config: Config = {
  categories: { content: { components: ["Hero", "Banner"] } },
  components: {
    Hero: {
      fields: { heading: { type: "text" }, size: { type: "select", options: [] } },
      render: ({ heading }) => <h1>{heading}</h1>,
    },
    Banner,
    Fancy: { render: () => <div /> },
    notAComponent: { label: "no render" },
  },
}
