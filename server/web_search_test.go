package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestWebSearchAuthenticationAndQuota(t *testing.T) {
	s, server, browser := setup(t)
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != http.MethodPost || r.URL.Path != "/v1/tools/search" || r.Header.Get("Authorization") != "Bearer test-key" {
			t.Error("unexpected DeepSeek request")
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil || len(body) != 3 || body["query"] != "考试 site:example.edu" || body["count"] != float64(5) || body["need_content"] != false {
			t.Errorf("unexpected DeepSeek payload: %v (%v)", body, err)
		}
		fmt.Fprint(w, `{"results":[{"title":"考试公告","url":"https://example.edu/notice","summary":"  报名日期：1 月 2 日。 ","content":"网页正文","site_name":"考试院","date":"2026-12-04T12:00:00+08:00"},{"title":"重复","url":"https://EXAMPLE.edu/notice#excerpt","summary":"重复"},{"title":"无效链接","url":"javascript:alert(1)","summary":"无效"},{"title":"第二份公告","url":"https://example.edu/second","summary":null,"snippet":"短摘要","site_name":null,"date":null}]}`)
	}))
	t.Cleanup(upstream.Close)
	s.searchEndpoint = upstream.URL + "/v1/tools/search"
	search := func(turn, call, query string) (int, string) {
		t.Helper()
		body, _ := json.Marshal(webSearchRequest{Query: query, TurnID: turn, CallID: call})
		res, err := browser.Post(server.URL+"/api/web-search", "application/json", bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(data)
	}
	query := "考试 site:example.edu"
	if status, _ := search("turn-1", "call-1", query); status != http.StatusUnauthorized {
		t.Fatalf("unauthenticated request got %d", status)
	}
	login(t, server, browser)
	if status, _ := search("turn-1", "call-1", query); status != http.StatusForbidden {
		t.Fatalf("disabled tool got %d", status)
	}
	s.cfg.webSearch = webSearchConfig{enabled: true, userDailyLimit: 3, globalDailyLimit: 4}
	if status, _ := search("turn-1", "call-1", strings.Repeat("考", 129)); status != http.StatusBadRequest {
		t.Fatalf("long query got %d", status)
	}
	status, body := search("turn-1", "call-1", " "+query+" ")
	if status != http.StatusOK || strings.Contains(body, "网页正文") {
		t.Fatalf("search got %d %s", status, body)
	}
	var result struct {
		Results    []webSearchResult `json:"results"`
		SearchedAt string            `json:"searchedAt"`
	}
	if err := json.Unmarshal([]byte(body), &result); err != nil || len(result.Results) != 2 || result.SearchedAt == "" {
		t.Fatalf("invalid search response: %s", body)
	}
	if first := result.Results[0]; first.PublishedAt != "2026-12-04T04:00:00Z" || first.Summary != "报名日期：1 月 2 日。" || first.SiteName != "考试院" || result.Results[1].Summary != "短摘要" {
		t.Fatalf("unexpected normalized results: %+v", result.Results)
	}
	for _, item := range []struct {
		turn, call string
		status     int
	}{
		{"turn-1", "call-1", http.StatusTooManyRequests},
		{"turn-1", "call-2", http.StatusOK},
		{"turn-1", "call-3", http.StatusTooManyRequests},
		{"turn-2", "call-1", http.StatusOK},
		{"turn-3", "call-1", http.StatusTooManyRequests},
	} {
		if status, body := search(item.turn, item.call, query); status != item.status {
			t.Fatalf("%s/%s got %d %s", item.turn, item.call, status, body)
		}
	}
	if calls.Load() != 3 {
		t.Fatalf("unexpected number of upstream calls: %d", calls.Load())
	}
}

func TestWebSearchCancelsProviderRequest(t *testing.T) {
	s, server, browser := setup(t)
	s.cfg.webSearch = webSearchConfig{enabled: true, userDailyLimit: 3, globalDailyLimit: 4}
	started := make(chan struct{})
	stopped := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		close(started)
		<-r.Context().Done()
		close(stopped)
	}))
	t.Cleanup(upstream.Close)
	s.searchEndpoint = upstream.URL
	login(t, server, browser)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL+"/api/web-search", strings.NewReader(`{"query":"考试","turnId":"turn-1","callId":"call-1"}`))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	done := make(chan error, 1)
	go func() {
		response, err := browser.Do(request)
		if response != nil {
			response.Body.Close()
		}
		done <- err
	}()
	select {
	case <-started:
	case err := <-done:
		t.Fatalf("search failed to reach the provider: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatal("provider request did not start")
	}
	cancel()
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Fatal("the provider request was not cancelled")
	}
}
