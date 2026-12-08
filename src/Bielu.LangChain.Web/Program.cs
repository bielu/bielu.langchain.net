using Bielu.LangChain.Web.Chat;
using Bielu.LangChain.Web.Components;

var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();
builder.Services.AddRazorComponents().AddInteractiveServerComponents();

// "apiservice" is resolved by service discovery, as the AppHost names it
builder.Services.AddHttpClient<ChatApi>(client => client.BaseAddress = new Uri("https+http://apiservice"));

var app = builder.Build();
app.MapDefaultEndpoints();
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error", createScopeForErrors: true);
}

app.UseStaticFiles();
app.UseAntiforgery();
app.MapRazorComponents<App>().AddInteractiveServerRenderMode();
app.Run();
