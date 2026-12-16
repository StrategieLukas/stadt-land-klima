export interface NavItem {
  id: string;
  label: string;
  link_type: "page" | "external" | "none";
  page_slug: string | null;
  external_url: string | null;
  open_new_tab: boolean;
  icon?: string | null;
  text_color?: string | null;
  text_color_dark?: string | null;
  image_id: string | null;
  description: string;
  dropdown_layout?: "preview" | "cards" | "list";
  children: NavItem[];
}

export type EditBuffer = Required<
  Omit<NavItem, "id" | "children" | "page_slug" | "external_url" | "dropdown_layout">
> & {
  page_slug: string;
  external_url: string;
  dropdown_layout: "" | NonNullable<NavItem["dropdown_layout"]>;
};
