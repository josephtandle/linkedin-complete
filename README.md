# LinkedIn Complete MCP Server

Your LinkedIn presence is running you instead of the other way around. Posting manually, copy-pasting analytics, jumping between tabs to check messages — it all adds up. LinkedIn Complete brings every LinkedIn action into your AI assistant so you can manage your whole presence without leaving your workflow.

## What It Does

| Category | Tools |
|----------|-------|
| Posts | `create_post`, `delete_post`, `list_posts`, `get_post_analytics` |
| Profile | `get_profile`, `update_profile`, `get_connections` |
| Company | `get_company`, `create_company_post`, `get_company_analytics`, `list_followers` |
| Jobs | `search_jobs`, `get_job`, `create_job_posting` |
| Messaging | `send_message`, `list_conversations`, `get_conversation` |
| Analytics | `get_profile_views`, `get_post_impressions`, `get_follower_analytics` |
| Search | `search_people`, `search_companies` |

## Setup

### Required Environment Variables

| Variable | Description |
|----------|-------------|
| `LINKEDIN_ACCESS_TOKEN` | LinkedIn OAuth 2.0 access token (required) |
| `LINKEDIN_CLIENT_ID` | LinkedIn app client ID (optional, for token refresh) |
| `LINKEDIN_CLIENT_SECRET` | LinkedIn app client secret (optional, for token refresh) |

### Getting a LinkedIn Access Token

1. Create a LinkedIn app at [developer.linkedin.com](https://developer.linkedin.com/)
2. Add the following OAuth 2.0 scopes: `openid`, `profile`, `email`, `w_member_social`
3. Complete the OAuth 2.0 authorization code flow to obtain an access token
4. Set `LINKEDIN_ACCESS_TOKEN` to the token value

## Health Check

```
GET /health
{"status":"ok","server":"linkedin-complete","version":"1.0.0"}
```

## MCP Endpoint

```
POST /mcp
```

## Usage Examples

**Create a post:**
```json
{
  "tool": "create_post",
  "author_urn": "urn:li:person:YOUR_ID",
  "text": "Excited to share our latest update...",
  "visibility": "PUBLIC"
}
```

**Search for people:**
```json
{
  "tool": "search_people",
  "keywords": "VP of Marketing",
  "company": "Acme Corp",
  "count": 10
}
```

**Get company analytics:**
```json
{
  "tool": "get_company_analytics",
  "organization_id": "12345678",
  "time_granularity": "MONTH",
  "count": 6
}
```

---

Built with the [MCPize](https://mcpize.com) framework.

Want to automate your business systems and LinkedIn outreach? Visit [mastermindshq.business](https://mastermindshq.business) for AI-powered business automation tools and training.
