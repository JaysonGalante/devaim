export interface PublishedComment {
  id: number;
  url: string;
  publishedAt: string;
}

export interface ReviewPublication {
  repo: string;
  issueNumber: number;
  branch: string;
  imageCount: number;
  comment: PublishedComment | null;
}

export interface ReportImageUpload {
  name: string;
  bytes: Uint8Array;
}
