package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

const (
	webSearchLimitPerTurn = 2
	webSearchResultLimit  = 5
	webSearchTimeout      = 8 * time.Second
	maxWebSearchResponse  = 256 << 10
)

type webSearchConfig struct {
	enabled          bool
	userDailyLimit   int
	globalDailyLimit int
}

func (cfg *webSearchConfig) load() error {
	switch env("APP_WEB_SEARCH_ENABLED", "0") {
	case "1":
		cfg.enabled = true
	case "0":
		return nil
	default:
		return fmt.Errorf("APP_WEB_SEARCH_ENABLED must be 0 or 1")
	}
	var err error
	cfg.userDailyLimit, err = envInt("APP_WEB_SEARCH_USER_DAILY_LIMIT", 30)
	if err != nil {
		return err
	}
	cfg.globalDailyLimit, err = envInt("APP_WEB_SEARCH_DAILY_LIMIT", 200)
	return err
}

func (s *appServer) webSearchReady() bool {
	return s.cfg.webSearch.enabled && s.modelReady() && s.mode() != "guest"
}

type webSearchRequest struct {
	Query  string `json:"query"`
	TurnID string `json:"turnId"`
	CallID string `json:"callId"`
	Scope  string `json:"scope,omitempty"`
}

type webSearchResult struct {
	Title       string `json:"title"`
	URL         string `json:"url"`
	Summary     string `json:"summary"`
	SiteName    string `json:"siteName,omitempty"`
	PublishedAt string `json:"publishedAt,omitempty"`
}

var (
	webSearchSiteOperator = regexp.MustCompile(`(?i)\bsite\s*:`)
	moocCoursePath        = regexp.MustCompile(`^/course/[A-Za-z0-9_-]+-([0-9]+)/?$`)
	bilibiliVideoPath     = regexp.MustCompile(`^/video/(BV[A-Za-z0-9]{10}|av[0-9]+)/?$`)
	positiveURLID         = regexp.MustCompile(`^[1-9][0-9]*$`)
)

func webSearchQuery(query, scope string) (string, error) {
	query = strings.TrimSpace(query)
	if query == "" || utf8.RuneCountInString(query) > 128 {
		return "", fmt.Errorf("请输入 1 至 128 个字符的搜索词")
	}
	var domain string
	switch scope {
	case "":
		return query, nil
	case "mooc":
		domain = "icourse163.org"
	case "bilibili":
		domain = "bilibili.com"
	default:
		return "", fmt.Errorf("课程搜索仅支持中国大学 MOOC 和 B 站")
	}
	if webSearchSiteOperator.MatchString(query) {
		return "", fmt.Errorf("课程搜索的站点由平台选项指定，请只填写课程或知识点")
	}
	query += " site:" + domain
	if utf8.RuneCountInString(query) > 128 {
		return "", fmt.Errorf("课程搜索词与站点条件合计最多 128 个字符，请缩短搜索词")
	}
	return query, nil
}

// Count attempts before calling the provider. A cancelled request may already have reached it.
func (s *store) reserveWebSearch(ctx context.Context, day, user string, input webSearchRequest, cfg webSearchConfig) (bool, error) {
	result, err := s.db.ExecContext(ctx, `INSERT INTO web_search_usage(day,user_id,turn_id,call_id)
	 SELECT ?,?,?,?
	 WHERE (SELECT COUNT(*) FROM web_search_usage WHERE day=?) < ?
	 AND (SELECT COUNT(*) FROM web_search_usage WHERE day=? AND user_id=?) < ?
	 AND (SELECT COUNT(*) FROM web_search_usage WHERE day=? AND user_id=? AND turn_id=?) < ?
	 ON CONFLICT DO NOTHING`, day, user, input.TurnID, input.CallID,
		day, cfg.globalDailyLimit, day, user, cfg.userDailyLimit, day, user, input.TurnID, webSearchLimitPerTurn)
	if err != nil {
		return false, err
	}
	inserted, err := result.RowsAffected()
	return inserted == 1, err
}

func (s *appServer) webSearch(c *gin.Context) {
	if !s.webSearchReady() {
		fail(c, http.StatusForbidden, "WEB_SEARCH_UNAVAILABLE", "当前应用会话未开通网页搜索")
		return
	}
	var input webSearchRequest
	if err := decode(c, &input); err != nil || !validID(input.TurnID) || !validID(input.CallID) {
		fail(c, http.StatusBadRequest, "INVALID_REQUEST", "网页搜索请求格式无效")
		return
	}
	query, err := webSearchQuery(input.Query, input.Scope)
	if err != nil {
		fail(c, http.StatusBadRequest, "INVALID_REQUEST", err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), webSearchTimeout)
	defer cancel()
	reserved, err := s.store.reserveWebSearch(ctx, budgetDay(time.Now()), c.GetString("userID"), input, s.cfg.webSearch)
	if err != nil {
		fail(c, http.StatusServiceUnavailable, "STORAGE_FAILED", "暂时无法记录网页搜索用量")
		return
	}
	if !reserved {
		fail(c, http.StatusTooManyRequests, "WEB_SEARCH_LIMIT", "网页搜索已达到用量上限，或该请求已提交")
		return
	}
	body, _ := json.Marshal(struct {
		Query       string `json:"query"`
		Count       int    `json:"count"`
		NeedContent bool   `json:"need_content"`
	}{Query: query, Count: webSearchResultLimit})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, s.searchEndpoint, bytes.NewReader(body))
	if err != nil {
		fail(c, http.StatusBadGateway, "WEB_SEARCH_UNAVAILABLE", "网页搜索服务暂不可用")
		return
	}
	request.Header.Set("Authorization", "Bearer "+s.cfg.apiKey)
	request.Header.Set("Content-Type", "application/json")
	response, err := s.client.Do(request)
	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			fail(c, http.StatusGatewayTimeout, "WEB_SEARCH_TIMEOUT", "网页搜索超时")
		} else if ctx.Err() == nil {
			fail(c, http.StatusBadGateway, "WEB_SEARCH_UNAVAILABLE", "网页搜索服务暂不可用")
		}
		return
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusTooManyRequests:
		fail(c, http.StatusTooManyRequests, "WEB_SEARCH_RATE_LIMIT", "网页搜索服务繁忙，请稍后再试")
		return
	case http.StatusPaymentRequired:
		fail(c, http.StatusServiceUnavailable, "WEB_SEARCH_BALANCE", "网页搜索服务余额不足")
		return
	case http.StatusRequestTimeout, http.StatusGatewayTimeout:
		fail(c, http.StatusGatewayTimeout, "WEB_SEARCH_TIMEOUT", "网页搜索超时")
		return
	default:
		fail(c, http.StatusBadGateway, "WEB_SEARCH_UNAVAILABLE", "网页搜索服务暂不可用")
		return
	}
	results, err := decodeWebSearchResults(response.Body, input.Scope)
	if err != nil {
		if ctx.Err() == context.DeadlineExceeded {
			fail(c, http.StatusGatewayTimeout, "WEB_SEARCH_TIMEOUT", "网页搜索超时")
		} else if ctx.Err() == nil {
			fail(c, http.StatusBadGateway, "WEB_SEARCH_PROTOCOL", "网页搜索响应无效")
		}
		return
	}
	c.JSON(http.StatusOK, gin.H{"results": results, "searchedAt": time.Now().UTC().Format(time.RFC3339)})
}

func decodeWebSearchResults(reader io.Reader, scope string) ([]webSearchResult, error) {
	var payload struct {
		Results []struct {
			Title    string `json:"title"`
			URL      string `json:"url"`
			Summary  string `json:"summary"`
			Snippet  string `json:"snippet"`
			SiteName string `json:"site_name"`
			Date     string `json:"date"`
		} `json:"results"`
	}
	body, err := io.ReadAll(io.LimitReader(reader, maxWebSearchResponse+1))
	if err != nil {
		return nil, err
	}
	if len(body) > maxWebSearchResponse || json.Unmarshal(body, &payload) != nil || payload.Results == nil {
		return nil, fmt.Errorf("invalid DeepSeek Search response")
	}
	results := make([]webSearchResult, 0, webSearchResultLimit)
	seen := make(map[string]bool)
	for _, item := range payload.Results {
		address, err := url.Parse(strings.TrimSpace(item.URL))
		if err != nil || address.Hostname() == "" || address.User != nil || address.Scheme != "https" && address.Scheme != "http" || len(item.URL) > 8192 {
			continue
		}
		link := address.String()
		address.Host = strings.ToLower(address.Host)
		address.Fragment = ""
		key := address.String()
		siteName := trimSearchText(item.SiteName, 100)
		if scope != "" {
			link, key, siteName = courseSearchLink(address, scope)
			if link == "" {
				continue
			}
		}
		title := strings.TrimSpace(item.Title)
		if seen[key] || title == "" {
			continue
		}
		summary := strings.TrimSpace(item.Summary)
		if summary == "" {
			summary = strings.TrimSpace(item.Snippet)
		}
		if scope != "" && summary == "" {
			continue
		}
		publishedAt := ""
		if date, err := time.Parse(time.RFC3339, item.Date); err == nil {
			publishedAt = date.UTC().Format(time.RFC3339)
		}
		results = append(results, webSearchResult{
			Title:       trimSearchText(title, 200),
			URL:         link,
			Summary:     trimSearchText(summary, 800),
			SiteName:    siteName,
			PublishedAt: publishedAt,
		})
		seen[key] = true
		if len(results) == webSearchResultLimit {
			break
		}
	}
	return results, nil
}

func courseSearchLink(address *url.URL, scope string) (link, key, siteName string) {
	if address.Port() != "" {
		return "", "", ""
	}
	host := address.Hostname()
	params := address.Query()
	address.RawPath = ""
	address.RawQuery = ""
	address.ForceQuery = false
	switch scope {
	case "mooc":
		if host != "www.icourse163.org" && host != "icourse163.org" {
			return "", "", ""
		}
		courseParams := url.Values{}
		if address.Path == "/course/detail.htm" && positiveURLID.MatchString(params.Get("cid")) {
			key = params.Get("cid")
			courseParams.Set("cid", key)
		} else if match := moocCoursePath.FindStringSubmatch(address.Path); match != nil {
			key = match[1]
		} else {
			return "", "", ""
		}
		if term := params.Get("tid"); positiveURLID.MatchString(term) {
			courseParams.Set("tid", term)
		}
		address.RawQuery = courseParams.Encode()
		siteName = "中国大学 MOOC"
	case "bilibili":
		if host != "www.bilibili.com" && host != "bilibili.com" && host != "m.bilibili.com" {
			return "", "", ""
		}
		match := bilibiliVideoPath.FindStringSubmatch(address.Path)
		if match == nil {
			return "", "", ""
		}
		key = match[1]
		if part := params.Get("p"); positiveURLID.MatchString(part) && part != "1" {
			address.RawQuery = url.Values{"p": {part}}.Encode()
			key += ":" + part
		}
		siteName = "哔哩哔哩"
	default:
		return "", "", ""
	}
	return address.String(), key, siteName
}

func trimSearchText(value string, limit int) string {
	characters := []rune(strings.TrimSpace(value))
	return string(characters[:min(limit, len(characters))])
}
