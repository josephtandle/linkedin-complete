// @ts-nocheck
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import fetch from "node-fetch";
import { z } from "zod";

const PORT = parseInt(process.env.PORT || "8080", 10);
const LINKEDIN_ACCESS_TOKEN = process.env.LINKEDIN_ACCESS_TOKEN || "";
const LINKEDIN_CLIENT_ID = process.env.LINKEDIN_CLIENT_ID || "";
const LINKEDIN_CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET || "";
const API_BASE = "https://api.linkedin.com/v2/";

// ---------------------------------------------------------------------------
// LinkedIn API helpers
// ---------------------------------------------------------------------------

async function liRequest(
  path: string,
  method = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<unknown> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${LINKEDIN_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
    "X-Restli-Protocol-Version": "2.0.0",
    ...extraHeaders,
  };
  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: unknown;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) {
    throw new Error(`LinkedIn API ${res.status}: ${text.slice(0, 300)}`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// MCP Server setup
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "linkedin-complete",
  version: "1.0.0",
});

// ==========================================
// 1. POSTS
// ==========================================

server.tool(
  "create_post",
  "Create a LinkedIn post (text, article, or share) on behalf of the authenticated user or a company page",
  {
    author_urn: z.string().describe("URN of the author, e.g. urn:li:person:ABC or urn:li:organization:123"),
    text: z.string().describe("Post body text"),
    visibility: z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN"]).default("PUBLIC").describe("Post visibility"),
    article_url: z.string().optional().describe("Optional URL to share as an article"),
    article_title: z.string().optional().describe("Title for the article share"),
    article_description: z.string().optional().describe("Description for the article share"),
  },
  async ({ author_urn, text, visibility, article_url, article_title, article_description }) => {
    const body: Record<string, unknown> = {
      author: author_urn,
      lifecycleState: "PUBLISHED",
      specificContent: {
        "com.linkedin.ugc.ShareContent": {
          shareCommentary: { text },
          shareMediaCategory: article_url ? "ARTICLE" : "NONE",
          ...(article_url ? {
            media: [{
              status: "READY",
              originalUrl: article_url,
              title: { text: article_title || "" },
              description: { text: article_description || "" },
            }],
          } : {}),
        },
      },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": visibility },
    };
    const result = await liRequest("ugcPosts", "POST", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "delete_post",
  "Delete a LinkedIn UGC post by its ID",
  {
    post_id: z.string().describe("UGC post ID, e.g. urn:li:ugcPost:1234567890"),
  },
  async ({ post_id }) => {
    const encoded = encodeURIComponent(post_id);
    await liRequest(`ugcPosts/${encoded}`, "DELETE");
    return { content: [{ type: "text", text: `Post ${post_id} deleted successfully.` }] };
  }
);

server.tool(
  "list_posts",
  "List recent UGC posts for a LinkedIn author (person or organization)",
  {
    author_urn: z.string().describe("Author URN, e.g. urn:li:person:ABC"),
    count: z.number().int().min(1).max(50).default(10).describe("Number of posts to return"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ author_urn, count, start }) => {
    const q = new URLSearchParams({
      q: "authors",
      authors: `List(${author_urn})`,
      count: String(count),
      start: String(start),
    });
    const result = await liRequest(`ugcPosts?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_post_analytics",
  "Get analytics for a specific LinkedIn post (impressions, clicks, likes, comments, shares)",
  {
    post_id: z.string().describe("UGC post ID or share URN"),
    start_date: z.string().optional().describe("ISO date string YYYY-MM-DD for analytics window start"),
    end_date: z.string().optional().describe("ISO date string YYYY-MM-DD for analytics window end"),
  },
  async ({ post_id, start_date, end_date }) => {
    const q = new URLSearchParams({
      q: "organizationalEntity",
      pivot: "SHARE",
      ugcPosts: post_id,
    });
    if (start_date) q.set("dateRange.start.day", start_date.split("-")[2]);
    const result = await liRequest(`organizationalEntityShareStatistics?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 2. PROFILE
// ==========================================

server.tool(
  "get_profile",
  "Get a LinkedIn member profile (default: authenticated user). Returns name, headline, summary, location, and more.",
  {
    fields: z.string().default("id,firstName,lastName,headline,summary,location,industry,profilePicture(displayImage~:playableStreams)").describe("Comma-separated list of fields to return"),
  },
  async ({ fields }) => {
    const result = await liRequest(`me?fields=${encodeURIComponent(fields)}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "update_profile",
  "Update the authenticated LinkedIn member's profile fields (headline, summary, etc.)",
  {
    patch: z.record(z.unknown()).describe("JSON patch object with fields to update, e.g. {\"headline\": {\"localized\": {\"en_US\": \"New Headline\"}}}"),
  },
  async ({ patch }) => {
    const result = await liRequest("me", "POST", patch, { "X-Restli-Method": "PARTIAL_UPDATE" });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_connections",
  "Get first-degree connections of the authenticated LinkedIn member",
  {
    count: z.number().int().min(1).max(500).default(50).describe("Number of connections to return"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ count, start }) => {
    const q = new URLSearchParams({ count: String(count), start: String(start) });
    const result = await liRequest(`connections?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 3. COMPANY
// ==========================================

server.tool(
  "get_company",
  "Get a LinkedIn Company / Organization page by ID or vanity name",
  {
    organization_id: z.string().describe("LinkedIn organization ID (numeric) or vanity name"),
    fields: z.string().default("id,name,description,websiteUrl,industryUrns,specialties,followerCount").describe("Comma-separated fields to return"),
  },
  async ({ organization_id, fields }) => {
    const isNumeric = /^\d+$/.test(organization_id);
    const path = isNumeric
      ? `organizations/${organization_id}?fields=${encodeURIComponent(fields)}`
      : `organizations?q=vanityName&vanityName=${encodeURIComponent(organization_id)}&fields=${encodeURIComponent(fields)}`;
    const result = await liRequest(path, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "create_company_post",
  "Create a post on behalf of a LinkedIn Company page",
  {
    organization_id: z.string().describe("LinkedIn organization numeric ID"),
    text: z.string().describe("Post body text"),
    visibility: z.enum(["PUBLIC", "LOGGED_IN"]).default("PUBLIC").describe("Post visibility"),
    article_url: z.string().optional().describe("Optional URL to include as an article share"),
    article_title: z.string().optional(),
    article_description: z.string().optional(),
  },
  async ({ organization_id, text, visibility, article_url, article_title, article_description }) => {
    const author = `urn:li:organization:${organization_id}`;
    const body: Record<string, unknown> = {
      author,
      lifecycleState: "PUBLISHED",
      specificContent: {
        "com.linkedin.ugc.ShareContent": {
          shareCommentary: { text },
          shareMediaCategory: article_url ? "ARTICLE" : "NONE",
          ...(article_url ? {
            media: [{
              status: "READY",
              originalUrl: article_url,
              title: { text: article_title || "" },
              description: { text: article_description || "" },
            }],
          } : {}),
        },
      },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": visibility },
    };
    const result = await liRequest("ugcPosts", "POST", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_company_analytics",
  "Get share / engagement analytics for a LinkedIn Company page",
  {
    organization_id: z.string().describe("LinkedIn organization numeric ID"),
    time_granularity: z.enum(["DAY", "MONTH"]).default("MONTH").describe("Granularity of data points"),
    count: z.number().int().default(12).describe("Number of time periods to return"),
  },
  async ({ organization_id, time_granularity, count }) => {
    const q = new URLSearchParams({
      q: "organizationalEntity",
      organizationalEntity: `urn:li:organization:${organization_id}`,
      timeGranularityType: time_granularity,
      count: String(count),
    });
    const result = await liRequest(`organizationalEntityShareStatistics?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "list_followers",
  "List followers of a LinkedIn Company page with demographic breakdown",
  {
    organization_id: z.string().describe("LinkedIn organization numeric ID"),
    count: z.number().int().min(1).max(100).default(20).describe("Number of followers to return"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ organization_id, count, start }) => {
    const q = new URLSearchParams({
      q: "organizationalEntity",
      organizationalEntity: `urn:li:organization:${organization_id}`,
      count: String(count),
      start: String(start),
    });
    const result = await liRequest(`organizationalEntityFollowerStatistics?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 4. JOBS
// ==========================================

server.tool(
  "search_jobs",
  "Search LinkedIn job postings by keywords, location, or company",
  {
    keywords: z.string().optional().describe("Job title or keywords"),
    location: z.string().optional().describe("Location, e.g. 'San Francisco, CA'"),
    company_id: z.string().optional().describe("LinkedIn organization ID to filter by company"),
    count: z.number().int().min(1).max(50).default(10).describe("Number of results"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ keywords, location, company_id, count, start }) => {
    const q = new URLSearchParams({ count: String(count), start: String(start) });
    if (keywords) q.set("keywords", keywords);
    if (location) q.set("locationFallback", location);
    if (company_id) q.set("f_C", company_id);
    const result = await liRequest(`jobSearch?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_job",
  "Get details of a specific LinkedIn job posting",
  {
    job_id: z.string().describe("LinkedIn job posting ID"),
  },
  async ({ job_id }) => {
    const result = await liRequest(`jobs/${job_id}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "create_job_posting",
  "Create a job posting on a LinkedIn Company page",
  {
    organization_id: z.string().describe("LinkedIn organization numeric ID"),
    title: z.string().describe("Job title"),
    description: z.string().describe("Full job description (HTML allowed)"),
    location: z.string().describe("Job location, e.g. 'Remote' or 'New York, NY'"),
    employment_type: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "TEMPORARY", "VOLUNTEER", "INTERNSHIP"]).default("FULL_TIME"),
    experience_level: z.enum(["ENTRY_LEVEL", "ASSOCIATE", "MID_SENIOR", "DIRECTOR", "EXECUTIVE", "NOT_APPLICABLE"]).default("MID_SENIOR"),
  },
  async ({ organization_id, title, description, location, employment_type, experience_level }) => {
    const body = {
      companyApplyUrl: "",
      description: { text: description },
      employmentStatus: employment_type,
      externalJobPostingId: `ext-${Date.now()}`,
      listedAt: Date.now(),
      jobPostingOperationType: "CREATE",
      title,
      location,
      experienceLevel: experience_level,
      company: `urn:li:organization:${organization_id}`,
    };
    const result = await liRequest("simpleJobPostings", "POST", body);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 5. MESSAGING
// ==========================================

server.tool(
  "send_message",
  "Send a LinkedIn message to one or more recipients",
  {
    recipient_urns: z.array(z.string()).describe("Array of recipient URNs, e.g. ['urn:li:person:ABC']"),
    body: z.string().describe("Message body text"),
    subject: z.string().optional().describe("Optional message subject"),
  },
  async ({ recipient_urns, body, subject }) => {
    const messageBody: Record<string, unknown> = {
      recipients: recipient_urns.map((urn) => ({ "com.linkedin.voyager.messaging.MessagingMember": { miniProfile: urn } })),
      subject: subject || "",
      body,
    };
    const result = await liRequest("messages", "POST", messageBody);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "list_conversations",
  "List LinkedIn message conversations for the authenticated user",
  {
    count: z.number().int().min(1).max(50).default(20).describe("Number of conversations to return"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ count, start }) => {
    const q = new URLSearchParams({ count: String(count), start: String(start) });
    const result = await liRequest(`conversations?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_conversation",
  "Get messages in a specific LinkedIn conversation thread",
  {
    conversation_id: z.string().describe("Conversation ID"),
    count: z.number().int().min(1).max(50).default(20).describe("Number of messages to return"),
  },
  async ({ conversation_id, count }) => {
    const q = new URLSearchParams({ count: String(count) });
    const result = await liRequest(`conversations/${conversation_id}/events?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 6. ANALYTICS
// ==========================================

server.tool(
  "get_profile_views",
  "Get profile view statistics for the authenticated LinkedIn member",
  {
    time_range: z.enum(["PAST_7_DAYS", "PAST_30_DAYS", "PAST_90_DAYS"]).default("PAST_30_DAYS").describe("Time range for profile views"),
  },
  async ({ time_range }) => {
    const days = time_range === "PAST_7_DAYS" ? 7 : time_range === "PAST_30_DAYS" ? 30 : 90;
    const endTime = Date.now();
    const startTime = endTime - days * 24 * 60 * 60 * 1000;
    const q = new URLSearchParams({
      q: "timeRange",
      "timeRange.start": String(startTime),
      "timeRange.end": String(endTime),
    });
    const result = await liRequest(`me/memberProfileViewsV2?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_post_impressions",
  "Get impression counts for posts by a specific author",
  {
    author_urn: z.string().describe("Author URN, e.g. urn:li:person:ABC"),
    time_granularity: z.enum(["DAY", "MONTH"]).default("MONTH"),
    count: z.number().int().default(6).describe("Number of time periods"),
  },
  async ({ author_urn, time_granularity, count }) => {
    const q = new URLSearchParams({
      q: "authors",
      authors: `List(${author_urn})`,
      timeGranularityType: time_granularity,
      count: String(count),
    });
    const result = await liRequest(`memberShareStatistics?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "get_follower_analytics",
  "Get follower growth analytics for a LinkedIn Company page",
  {
    organization_id: z.string().describe("LinkedIn organization numeric ID"),
    time_granularity: z.enum(["DAY", "MONTH"]).default("MONTH").describe("Granularity of data"),
    count: z.number().int().default(12).describe("Number of time periods to return"),
  },
  async ({ organization_id, time_granularity, count }) => {
    const q = new URLSearchParams({
      q: "organizationalEntity",
      organizationalEntity: `urn:li:organization:${organization_id}`,
      timeGranularityType: time_granularity,
      count: String(count),
    });
    const result = await liRequest(`organizationalEntityFollowerStatistics?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ==========================================
// 7. SEARCH
// ==========================================

server.tool(
  "search_people",
  "Search LinkedIn people by name, title, company, or location",
  {
    keywords: z.string().optional().describe("Search keywords (name, skills, title)"),
    title: z.string().optional().describe("Filter by current job title"),
    company: z.string().optional().describe("Filter by company name"),
    location: z.string().optional().describe("Filter by location"),
    count: z.number().int().min(1).max(50).default(10).describe("Number of results"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ keywords, title, company, location, count, start }) => {
    const q = new URLSearchParams({
      q: "people",
      count: String(count),
      start: String(start),
    });
    if (keywords) q.set("keywords", keywords);
    if (title) q.set("currentTitle", title);
    if (company) q.set("currentCompany", company);
    if (location) q.set("geoUrn", location);
    const result = await liRequest(`search?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.tool(
  "search_companies",
  "Search LinkedIn Company pages by name, industry, or keywords",
  {
    keywords: z.string().describe("Company name or keywords"),
    industry: z.string().optional().describe("Industry filter, e.g. 'Technology'"),
    count: z.number().int().min(1).max(50).default(10).describe("Number of results"),
    start: z.number().int().default(0).describe("Pagination offset"),
  },
  async ({ keywords, industry, count, start }) => {
    const q = new URLSearchParams({
      q: "companiesV2",
      keywords,
      count: String(count),
      start: String(start),
    });
    if (industry) q.set("facetIndustry", industry);
    const result = await liRequest(`organizationSearch?${q}`, "GET");
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// ---------------------------------------------------------------------------
// Express app + health endpoint
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", server: "linkedin-complete", version: "1.0.0" });
});

app.all("/mcp", async (req, res) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => transport.close());
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

app.listen(PORT, () => {
  console.log(`LinkedIn Complete MCP server running on port ${PORT}`);
});
