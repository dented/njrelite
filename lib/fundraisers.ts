export type Fundraiser = {
  id: string;
  title: string;
  date: string;
  location: string;
  link?: string;
  description: string;
  icon: string;
  accent: string;
  image: string;
  featured: boolean;
  offerings: string[];
  sortOrder: number;
};
