using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using TallySyncApp.Services;
var socket = new TcpListener(IPAddress.Loopback, 0); socket.Start(); int port = ((IPEndPoint)socket.LocalEndpoint).Port; socket.Stop();
using var server = new HttpListener(); server.Prefixes.Add($"http://127.0.0.1:{port}/"); server.Start();
var id = Guid.NewGuid().ToString();
var first = Task.Run(async () => {
    var ctx = await server.GetContextAsync();
    var body = await new StreamReader(ctx.Request.InputStream).ReadToEndAsync();
    if (ctx.Request.HttpMethod != "PATCH" || !ctx.Request.QueryString["company_id"]!.StartsWith("eq.") || ctx.Request.QueryString["id"] != "eq." + id || ctx.Request.QueryString["guid"] != "eq.tally-guid" || ctx.Request.QueryString["alter_id"] != "eq.123" || ctx.Request.QueryString["is_deleted"] != "eq.false" || !body.Contains("\"is_deleted\":true")) throw new Exception("Unsafe request");
    var bytes = Encoding.UTF8.GetBytes($"[{{\"id\":\"{id}\",\"is_deleted\":true}}]"); ctx.Response.ContentType = "application/json"; ctx.Response.ContentLength64 = bytes.Length; await ctx.Response.OutputStream.WriteAsync(bytes); ctx.Response.Close();
});
using var api = new ApiClient($"http://127.0.0.1:{port}", "test-key"); api.SetUserToken("test-token");
if (!await api.SoftDeleteReconciledVoucherAsync("company-one", new CloudVoucherIdentity { Id = id, Guid = "tally-guid", AlterId = "123", IsDeleted = false })) throw new Exception("Expected verified delete");
await first;
var second = Task.Run(async () => { var c = await server.GetContextAsync(); var bytes = Encoding.UTF8.GetBytes("[]"); c.Response.ContentLength64 = bytes.Length; await c.Response.OutputStream.WriteAsync(bytes); c.Response.Close(); });
if (await api.SoftDeleteReconciledVoucherAsync("company-one", new CloudVoucherIdentity { Id = id, Guid = "tally-guid", AlterId = "123", IsDeleted = false })) throw new Exception("Empty update must not count as delete");
await second;
if (await api.SoftDeleteReconciledVoucherAsync("company-one", new CloudVoucherIdentity { Id = id, Guid = "tally-guid", AlterId = "123", IsDeleted = null })) throw new Exception("Unknown state must fail closed");

var restoreId1 = Guid.NewGuid().ToString();
var restoreId2 = Guid.NewGuid().ToString();
var restoreCandidates = new[]
{
    new CloudVoucherIdentity { Id = restoreId1, Guid = "g-1", AlterId = "10", IsDeleted = true },
    new CloudVoucherIdentity { Id = restoreId2, Guid = "g-2", AlterId = "11", IsDeleted = true }
};
var restoreOk = Task.Run(async () => {
    var ctx = await server.GetContextAsync();
    var body = await new StreamReader(ctx.Request.InputStream).ReadToEndAsync();
    var idParam = ctx.Request.QueryString["id"] ?? "";
    if (ctx.Request.HttpMethod != "PATCH" || !ctx.Request.QueryString["company_id"]!.StartsWith("eq.")
        || !idParam.StartsWith("in.(") || !idParam.Contains(restoreId1) || !idParam.Contains(restoreId2)
        || ctx.Request.QueryString["is_deleted"] != "eq.true" || !body.Contains("\"is_deleted\":false"))
        throw new Exception("Unsafe restore request");
    var bytes = Encoding.UTF8.GetBytes($"[{{\"id\":\"{restoreId1}\",\"is_deleted\":false}},{{\"id\":\"{restoreId2}\",\"is_deleted\":false}}]");
    ctx.Response.ContentType = "application/json"; ctx.Response.ContentLength64 = bytes.Length; await ctx.Response.OutputStream.WriteAsync(bytes); ctx.Response.Close();
});
if (await api.RestoreReconciledVouchersAsync("company-one", restoreCandidates) != 2) throw new Exception("Expected 2 restored vouchers");
await restoreOk;

var restoreShort = Task.Run(async () => {
    var ctx = await server.GetContextAsync();
    var bytes = Encoding.UTF8.GetBytes($"[{{\"id\":\"{restoreId1}\",\"is_deleted\":false}}]");
    ctx.Response.ContentType = "application/json"; ctx.Response.ContentLength64 = bytes.Length; await ctx.Response.OutputStream.WriteAsync(bytes); ctx.Response.Close();
});
if (await api.RestoreReconciledVouchersAsync("company-one", restoreCandidates) != 1) throw new Exception("Short restore response must report exact confirmed count");
await restoreShort;

var restoreEmpty = Task.Run(async () => {
    var ctx = await server.GetContextAsync();
    var bytes = Encoding.UTF8.GetBytes("[]");
    ctx.Response.ContentType = "application/json"; ctx.Response.ContentLength64 = bytes.Length; await ctx.Response.OutputStream.WriteAsync(bytes); ctx.Response.Close();
});
if (await api.RestoreReconciledVouchersAsync("company-one", restoreCandidates) != 0) throw new Exception("Empty restore response must return 0");
await restoreEmpty;

Console.WriteLine("Scoped soft-delete and restore HTTP checks passed.");

