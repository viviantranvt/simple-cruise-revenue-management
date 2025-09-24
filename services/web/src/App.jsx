
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import Papa from "papaparse";
import {
  Badge,
  Button,
  Center,
  Container,
  Group,
  Loader,
  Paper,
  ScrollArea,
  SimpleGrid,
  Stack,
  Tabs,
  Table,
  Text,
  Title,
} from "@mantine/core";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LineChart,
  Line,
} from "recharts";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:8000";

const formatCurrency = (value) =>
  Number.isFinite(value) ? value.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }) : "-$-";

const formatNumber = (value, digits = 2) =>
  Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: digits }) : "--";

const toNumber = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
};

export default function App() {
  const [sample, setSample] = useState([]);
  const [records, setRecords] = useState([]);
  const [csvText, setCsvText] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [isCsvLoading, setIsCsvLoading] = useState(false);
  const [lastRunAt, setLastRunAt] = useState(null);
  const [activeTab, setActiveTab] = useState("dashboard");

  const fetchCsvData = async (showError = true) => {
    setIsCsvLoading(true);
    try {
      const resp = await fetch(`${API_BASE}/recs.csv`, { cache: "no-store" });
      if (!resp.ok) {
        throw new Error(`Failed to fetch recs.csv (HTTP ${resp.status})`);
      }
      const text = await resp.text();
      setCsvText(text);
      const parsed = Papa.parse(text.trim(), {
        header: true,
        skipEmptyLines: true,
      });
      const cleaned = parsed.data
        .map((row) => ({
          voyage_id: Number(row.voyage_id),
          cabin_type_id: Number(row.cabin_type_id),
          date: row.date,
          available: toNumber(row.available),
          current_price: toNumber(row.current_price),
          rec_price: toNumber(row.rec_price),
          expected_sales: toNumber(row.expected_sales),
          expected_revenue: toNumber(row.expected_revenue),
          reason_codes: row.reason_codes || "",
        }))
        .filter((row) => !Number.isNaN(row.voyage_id) && row.date);
      setRecords(cleaned);
      return cleaned;
    } catch (e) {
      if (showError) {
        setError(e?.message || "Failed to load CSV");
      }
      throw e;
    } finally {
      setIsCsvLoading(false);
    }
  };

  const run = async () => {
    try {
      setIsRunning(true);
      setError("");
      setStatus("");
      const { data } = await axios.get(`${API_BASE}/recs/run`);
      setSample(data?.sample ?? []);
      const recs = await fetchCsvData(false);
      setStatus("");
      setLastRunAt(new Date());
      if (recs.length) {
        setActiveTab("dashboard");
      }
    } catch (e) {
      setError(e?.message || "Failed to run recommendations");
    } finally {
      setIsRunning(false);
    }
  };

  const loadCsv = async () => {
    try {
      setError("");
      const recs = await fetchCsvData();
      if (recs.length) {
        setStatus("");
      }
    } catch (e) {
      // error already handled in fetchCsvData
    }
  };

  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const metrics = useMemo(() => {
    if (!records.length) {
      return {
        totalRevenue: 0,
        avgPriceChange: 0,
        priceIncreasePct: 0,
        medianExpectedSales: 0,
        topVoyages: [],
        revenueByCabin: [],
        revenueTrend: [],
      };
    }

    const totalRevenue = records.reduce((sum, row) => sum + toNumber(row.expected_revenue), 0);
    const avgPriceChange =
      records.reduce((sum, row) => sum + (toNumber(row.rec_price) - toNumber(row.current_price)), 0) /
      records.length;
    const priceIncreasePct =
      (records.filter((row) => toNumber(row.rec_price) > toNumber(row.current_price)).length / records.length) * 100;
    const sortedSales = records
      .map((row) => toNumber(row.expected_sales))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const mid = Math.floor(sortedSales.length / 2);
    const medianExpectedSales =
      sortedSales.length % 2 === 0 && sortedSales.length > 0
        ? (sortedSales[mid - 1] + sortedSales[mid]) / 2
        : sortedSales[mid] ?? 0;

    const voyageMap = new Map();
    records.forEach((row) => {
      const key = row.voyage_id ?? "Unknown";
      voyageMap.set(key, (voyageMap.get(key) || 0) + toNumber(row.expected_revenue));
    });
    const topVoyages = Array.from(voyageMap.entries())
      .map(([voyage_id, expected_revenue]) => ({ voyage_id, expected_revenue }))
      .sort((a, b) => b.expected_revenue - a.expected_revenue)
      .slice(0, 5);

    const cabinMap = new Map();
    records.forEach((row) => {
      const key = row.cabin_type_id ?? "Unknown";
      cabinMap.set(key, (cabinMap.get(key) || 0) + toNumber(row.expected_revenue));
    });
    const revenueByCabin = Array.from(cabinMap.entries())
      .map(([cabin_type_id, expected_revenue]) => ({ cabin_type_id, expected_revenue }))
      .sort((a, b) => b.expected_revenue - a.expected_revenue);

    const dateMap = new Map();
    records.forEach((row) => {
      const key = row.date;
      dateMap.set(key, (dateMap.get(key) || 0) + toNumber(row.expected_revenue));
    });
    const revenueTrend = Array.from(dateMap.entries())
      .map(([date, expected_revenue]) => ({ date, expected_revenue }))
      .sort((a, b) => (a.date > b.date ? 1 : -1));

    return {
      totalRevenue,
      avgPriceChange,
      priceIncreasePct,
      medianExpectedSales,
      topVoyages,
      revenueByCabin,
      revenueTrend,
    };
  }, [records]);

  const priceChangeFormatter = (value) => {
    const formatted = formatCurrency(Math.abs(value));
    return value >= 0 ? formatted : `-${formatted}`;
  };

  return (
    <Container size="lg" pt="xl" pb="xl">
      <Group justify="space-between" align="center" mb="md">
        <Title order={2}>Simple Cruise Revenue Management (POC)</Title>
        <Group>
          <Button onClick={run} loading={isRunning} loaderProps={{ size: "sm" }}>
            Run Recommendations
          </Button>
          <Button component="a" href={`${API_BASE}/recs.csv`} variant="default">
            Download CSV
          </Button>
        </Group>
      </Group>
      {error && (
        <Paper withBorder p="sm" mb="sm" radius="md" color="red">
          <Text c="red">{error}</Text>
        </Paper>
      )}
      {!error && status && (
        <Text c="green" mb="xs">
          {status}
        </Text>
      )}
      {!error && lastRunAt && (
        <Text size="sm" c="dimmed" mb="sm">
          Last run at {lastRunAt.toLocaleString()}
        </Text>
      )}
      <Tabs value={activeTab} onChange={setActiveTab} keepMounted={false} defaultValue="dashboard">
        <Tabs.List>
          <Tabs.Tab value="dashboard">Dashboard</Tabs.Tab>
          <Tabs.Tab value="preview">Preview</Tabs.Tab>
          <Tabs.Tab value="results">Full Results</Tabs.Tab>
          <Tabs.Tab value="csv">CSV Text</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="dashboard" pt="md">
          {isRunning && !records.length ? (
            <Center py="xl">
              <Loader size="lg" />
            </Center>
          ) : records.length === 0 ? (
            <Paper withBorder p="xl" radius="md">
              <Center>
                <Text c="dimmed">Run recommendations to populate the dashboard.</Text>
              </Center>
            </Paper>
          ) : (
            <Stack gap="md">
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
                <Paper withBorder p="md" radius="md">
                  <Text size="sm" c="dimmed">
                    Projected revenue
                  </Text>
                  <Title order={3}>{formatCurrency(metrics.totalRevenue)}</Title>
                </Paper>
                <Paper withBorder p="md" radius="md">
                  <Text size="sm" c="dimmed">
                    Avg price change
                  </Text>
                  <Title order={3}>{priceChangeFormatter(metrics.avgPriceChange)}</Title>
                </Paper>
                <Paper withBorder p="md" radius="md">
                  <Text size="sm" c="dimmed">
                    Price increases
                  </Text>
                  <Title order={3}>{formatNumber(metrics.priceIncreasePct, 1)}%</Title>
                </Paper>
                <Paper withBorder p="md" radius="md">
                  <Text size="sm" c="dimmed">
                    Median expected sales
                  </Text>
                  <Title order={3}>{formatNumber(metrics.medianExpectedSales, 2)}</Title>
                </Paper>
              </SimpleGrid>

              <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
                <Paper withBorder p="md" radius="md" style={{ height: 320 }}>
                  <Text size="sm" c="dimmed" mb="sm">
                    Top voyages by expected revenue
                  </Text>
                  {metrics.topVoyages.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.topVoyages}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="voyage_id" label={{ value: "Voyage", position: "insideBottom", offset: -4 }} />
                        <YAxis tickFormatter={(value) => formatNumber(value / 1000, 0) + "k"} />
                        <Tooltip formatter={(value) => formatCurrency(value)} labelFormatter={(label) => `Voyage ${label}`} />
                        <Bar dataKey="expected_revenue" fill="#1c7ed6" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Center h="100%">
                      <Text c="dimmed">No data yet</Text>
                    </Center>
                  )}
                </Paper>

                <Paper withBorder p="md" radius="md" style={{ height: 320 }}>
                  <Text size="sm" c="dimmed" mb="sm">
                    Revenue by cabin type
                  </Text>
                  {metrics.revenueByCabin.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metrics.revenueByCabin}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="cabin_type_id" label={{ value: "Cabin type", position: "insideBottom", offset: -4 }} />
                        <YAxis tickFormatter={(value) => formatNumber(value / 1000, 0) + "k"} />
                        <Tooltip formatter={(value) => formatCurrency(value)} labelFormatter={(label) => `Cabin ${label}`} />
                        <Bar dataKey="expected_revenue" fill="#82c91e" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <Center h="100%">
                      <Text c="dimmed">No data yet</Text>
                    </Center>
                  )}
                </Paper>
              </SimpleGrid>

              <Paper withBorder p="md" radius="md" style={{ height: 320 }}>
                <Text size="sm" c="dimmed" mb="sm">
                  Revenue trend by sail date
                </Text>
                {metrics.revenueTrend.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={metrics.revenueTrend}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" />
                      <YAxis tickFormatter={(value) => formatNumber(value / 1000, 0) + "k"} />
                      <Tooltip formatter={(value) => formatCurrency(value)} />
                      <Line type="monotone" dataKey="expected_revenue" stroke="#1c7ed6" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <Center h="100%">
                    <Text c="dimmed">No data yet</Text>
                  </Center>
                )}
              </Paper>
            </Stack>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="preview" pt="md">
          <Paper withBorder p="md" radius="md">
            {isRunning && !sample.length ? (
              <Center py="lg">
                <Loader />
              </Center>
            ) : (
              <pre style={{ maxHeight: 340, overflow: "auto", margin: 0 }}>
                {JSON.stringify(sample, null, 2)}
              </pre>
            )}
          </Paper>
        </Tabs.Panel>

        <Tabs.Panel value="results" pt="md">
          {records.length === 0 ? (
            <Paper withBorder p="md" radius="md">
              <Text c="dimmed">No results yet. Run recommendations to populate the table.</Text>
            </Paper>
          ) : (
            <Paper withBorder radius="md">
              <ScrollArea h={360} px="md" py="sm">
                <Table striped highlightOnHover stickyHeader>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Voyage</Table.Th>
                      <Table.Th>Cabin</Table.Th>
                      <Table.Th>Date</Table.Th>
                      <Table.Th>Available</Table.Th>
                      <Table.Th ta="right">Current price</Table.Th>
                      <Table.Th ta="right">Rec price</Table.Th>
                      <Table.Th ta="right">Δ Price</Table.Th>
                      <Table.Th ta="right">Expected sales</Table.Th>
                      <Table.Th ta="right">Expected revenue</Table.Th>
                      <Table.Th>Reason codes</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {records.map((row, idx) => {
                      const priceDelta = toNumber(row.rec_price) - toNumber(row.current_price);
                      const pct = toNumber(row.current_price)
                        ? (priceDelta / toNumber(row.current_price)) * 100
                        : 0;
                      const reasons = (row.reason_codes || "")
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean);
                      return (
                        <Table.Tr key={`${row.voyage_id}-${row.cabin_type_id}-${row.date}-${idx}`}>
                          <Table.Td>{row.voyage_id}</Table.Td>
                          <Table.Td>{row.cabin_type_id}</Table.Td>
                          <Table.Td>{row.date}</Table.Td>
                          <Table.Td>{formatNumber(row.available, 0)}</Table.Td>
                          <Table.Td ta="right">{formatCurrency(row.current_price)}</Table.Td>
                          <Table.Td ta="right">{formatCurrency(row.rec_price)}</Table.Td>
                          <Table.Td ta="right">
                            {priceChangeFormatter(priceDelta)}
                            <Text size="xs" c="dimmed">
                              {formatNumber(pct, 1)}%
                            </Text>
                          </Table.Td>
                          <Table.Td ta="right">{formatNumber(row.expected_sales, 2)}</Table.Td>
                          <Table.Td ta="right">{formatCurrency(row.expected_revenue)}</Table.Td>
                          <Table.Td>
                            <Group gap={4} wrap="wrap">
                              {reasons.length === 0 ? (
                                <Badge variant="light" color="gray">
                                  n/a
                                </Badge>
                              ) : (
                                reasons.map((reason) => (
                                  <Badge key={reason} variant="light" color="blue">
                                    {reason}
                                  </Badge>
                                ))
                              )}
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </ScrollArea>
            </Paper>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="csv" pt="md">
          <Stack gap="sm">
            <Group>
              <Button onClick={loadCsv} loading={isCsvLoading} loaderProps={{ size: "sm" }}>
                Refresh CSV
              </Button>
              {isCsvLoading && <Loader size="sm" />}
            </Group>
            <Paper withBorder p="md" radius="md">
              {isCsvLoading && !csvText ? (
                <Center py="lg">
                  <Loader />
                </Center>
              ) : (
                <pre style={{ maxHeight: 340, overflow: "auto", margin: 0 }}>{csvText.slice(0, 10000)}</pre>
              )}
            </Paper>
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Container>
  );
}

