package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/net/html"
)

type coursePreview struct {
	Title           string `json:"title,omitempty"`
	Thumbnail       string `json:"thumbnail,omitempty"`
	Creator         string `json:"creator,omitempty"`
	Part            string `json:"part,omitempty"`
	PlayCount       *int64 `json:"playCount,omitempty"`
	DurationSeconds int    `json:"durationSeconds,omitempty"`
}

var moocCover = regexp.MustCompile(`\bbigPhoto\s*:\s*"([^"\r\n]+)"`)

func (s *appServer) coursePreview(c *gin.Context) {
	raw := c.Query("url")
	page, err := url.Parse(raw)
	if err != nil || len(raw) > 4096 || page.User != nil || page.Scheme != "http" && page.Scheme != "https" {
		c.Status(http.StatusNoContent)
		return
	}
	page.Host = strings.ToLower(page.Host)
	page.Fragment = ""
	scope := "bilibili"
	if page.Hostname() == "www.icourse163.org" || page.Hostname() == "icourse163.org" {
		scope = "mooc"
	}
	link, _, _ := courseSearchLink(page, scope)
	if link == "" {
		c.Status(http.StatusNoContent)
		return
	}
	if cached := s.previewCache.get(link); cached != nil {
		c.Data(http.StatusOK, "application/json", cached)
		return
	}
	select {
	case s.previewSlots <- struct{}{}:
		defer func() { <-s.previewSlots }()
	default:
		c.Status(http.StatusNoContent)
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 3*time.Second)
	defer cancel()
	preview := s.loadCoursePreview(ctx, page, scope)
	if c.Request.Context().Err() != nil {
		return
	}
	ttl := 30 * time.Minute
	if preview == (coursePreview{}) {
		ttl = 2 * time.Minute
	}
	body, _ := json.Marshal(preview)
	s.previewCache.put(link, body, ttl)
	c.Data(http.StatusOK, "application/json", body)
}

func (s *appServer) loadCoursePreview(ctx context.Context, page *url.URL, scope string) coursePreview {
	upstream := *page
	upstream.Scheme = "https"
	upstream.Host = "www.icourse163.org"
	if scope == "bilibili" {
		videoID := strings.TrimSuffix(strings.TrimPrefix(page.Path, "/video/"), "/")
		params := url.Values{"bvid": {videoID}}
		if strings.HasPrefix(videoID, "av") {
			params = url.Values{"aid": {strings.TrimPrefix(videoID, "av")}}
		}
		upstream = url.URL{Scheme: "https", Host: "api.bilibili.com", Path: "/x/web-interface/view", RawQuery: params.Encode()}
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, upstream.String(), nil)
	if err != nil {
		return coursePreview{}
	}
	response, err := s.client.Do(request)
	if err != nil {
		return coursePreview{}
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return coursePreview{}
	}
	reader := io.LimitReader(response.Body, 512<<10)
	if scope == "bilibili" {
		part, _ := strconv.Atoi(page.Query().Get("p"))
		return parseBilibiliPreview(reader, part)
	}
	return parseMOOCPreview(reader)
}

func previewThumbnail(raw, scope string) string {
	address, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || address.User != nil || address.Port() != "" || address.Scheme != "" && address.Scheme != "http" && address.Scheme != "https" {
		return ""
	}
	host := strings.ToLower(address.Hostname())
	allowed := scope == "bilibili" && strings.HasSuffix(host, ".hdslb.com") ||
		scope == "mooc" && (host == "edu-image.nosdn.127.net" || host == "mooc-image.nosdn.127.net")
	if !allowed || address.Path == "" || len(raw) > 4096 {
		return ""
	}
	address.Scheme = "https"
	address.Fragment = ""
	return address.String()
}

func parseBilibiliPreview(reader io.Reader, part int) coursePreview {
	var result struct {
		Code *int `json:"code"`
		Data struct {
			Title    string `json:"title"`
			Pic      string `json:"pic"`
			Duration int    `json:"duration"`
			Owner    struct {
				Name string `json:"name"`
			} `json:"owner"`
			Stat struct {
				View *int64 `json:"view"`
			} `json:"stat"`
			Pages []struct {
				Page     int    `json:"page"`
				Part     string `json:"part"`
				Duration int    `json:"duration"`
			} `json:"pages"`
		} `json:"data"`
	}
	if json.NewDecoder(reader).Decode(&result) != nil || result.Code == nil || *result.Code != 0 || result.Data.Title == "" {
		return coursePreview{}
	}
	d := result.Data
	preview := coursePreview{Title: trimSearchText(d.Title, 200), Thumbnail: previewThumbnail(d.Pic, "bilibili"), Creator: trimSearchText(d.Owner.Name, 100), PlayCount: d.Stat.View}
	if part == 0 {
		preview.DurationSeconds = d.Duration
	}
	for _, page := range d.Pages {
		if page.Page == part {
			preview.Part = trimSearchText(page.Part, 120)
			preview.DurationSeconds = page.Duration
			break
		}
	}
	return preview
}

func parseMOOCPreview(reader io.Reader) coursePreview {
	body, err := io.ReadAll(reader)
	if err != nil {
		return coursePreview{}
	}
	var preview coursePreview
	tokens := html.NewTokenizer(bytes.NewReader(body))
	for token := tokens.Next(); token != html.ErrorToken; token = tokens.Next() {
		if token != html.StartTagToken && token != html.SelfClosingTagToken {
			continue
		}
		tag := tokens.Token()
		if tag.Data == "body" {
			break
		}
		if tag.Data != "meta" {
			continue
		}
		var property, content string
		for _, attr := range tag.Attr {
			switch attr.Key {
			case "property":
				property = attr.Val
			case "content":
				content = attr.Val
			}
		}
		switch property {
		case "og:title":
			preview.Title = trimSearchText(content, 200)
		case "og:image":
			preview.Thumbnail = previewThumbnail(content, "mooc")
		}
	}
	if preview.Thumbnail == "" {
		if match := moocCover.FindSubmatch(body); match != nil {
			preview.Thumbnail = previewThumbnail(string(match[1]), "mooc")
		}
	}
	if split := strings.LastIndexByte(preview.Title, '_'); split > 0 {
		school := strings.TrimSpace(preview.Title[split+1:])
		if strings.HasSuffix(school, "大学") || strings.HasSuffix(school, "学院") {
			preview.Creator = school
			preview.Title = strings.TrimSpace(preview.Title[:split])
		}
	}
	return preview
}
